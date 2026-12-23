/*
 * Schafkopf nach den Regeln des Bayerischen Schafkopf-Vereins (BSV),
 * dazu einige verbreitete Hausregeln als Optionen.
 *
 * Ablauf: [legen] → ansage → play → end
 *   Sonderwege: neu (alle sagen weiter, neu geben), sie (alle acht Ober und Unter auf einer Hand)
 *
 * Wer Mitspieler ist, steht nirgends im Zustand. Es wird immer aus dem Ruf-Ass
 * (Hand und gespielte Karten) abgeleitet, damit nichts auseinanderlaufen kann.
 *
 * Spiele heißen 'ruf:C', 'wenz', 'geier', 'solo:H'. Ein '+' am Ende heißt Tout.
 */
export default (kit) => {
  const { suit, rank, eyes, show, sum, SUIT_NAMES } = kit;

  const SEATS = [0, 1, 2, 3];
  const SUIT_POWER = { C: 3, S: 2, H: 1, D: 0 };
  const PLAIN_POWER = { 7: 0, 8: 1, 9: 2, J: 3, Q: 4, K: 5, T: 6, A: 7 };
  const CALLABLE = ['C', 'S', 'D'];
  const SOLO_SUITS = ['C', 'S', 'H', 'D'];
  /** Rangfolge der Spiele (BSV 2.4.4). Der Geier steht unter dem Wenz. */
  const HEIGHT = { ruf: 1, geier: 2, wenz: 3, solo: 4, 'geier+': 5, 'wenz+': 6, 'solo+': 7 };
  const BASE = { ruf: 1, geier: 5, wenz: 5, solo: 5, sie: 5 };

  const lower = (text) => text.toLowerCase();
  const aceName = (s) => ({ de: `${SUIT_NAMES[s].de}-Ass`, en: `ace of ${lower(SUIT_NAMES[s].en)}` });

  /* ---------------------------------------------------------------- */
  /* Spiele                                                            */
  /* ---------------------------------------------------------------- */
  function parse(id, seat) {
    const tout = id.endsWith('+');
    const [type, s] = (tout ? id.slice(0, -1) : id).split(':');
    return { type, suit: s || null, tout, seat };
  }
  const height = (id) => { const g = parse(id); return HEIGHT[g.type + (g.tout ? '+' : '')]; };
  function gameName(g) {
    const tout = g.tout ? ' Tout' : '';
    if (g.type === 'ruf') return { de: 'Rufspiel', en: 'Rufspiel' };
    if (g.type === 'ramsch') return { de: 'Ramsch', en: 'Ramsch' };
    if (g.type === 'sie') return { de: 'Sie', en: 'Sie' };
    if (g.type === 'solo') return { de: `${SUIT_NAMES[g.suit].de}-Solo${tout}`, en: `${SUIT_NAMES[g.suit].en} solo${tout}` };
    const name = g.type === 'wenz' ? 'Wenz' : 'Geier';
    return { de: name + tout, en: name + tout };
  }

  /* ---------------------------------------------------------------- */
  /* Karten: Trumpf, Stärke, Bedienen                                  */
  /* ---------------------------------------------------------------- */
  /** Trumpfart: 'J' im Wenz, 'Q' im Geier, sonst die Trumpffarbe unter Obern und Untern. */
  function mode(state) {
    const g = state.game;
    if (!g) return 'H';
    return g.type === 'wenz' ? 'J' : g.type === 'geier' ? 'Q' : g.type === 'solo' ? g.suit : 'H';
  }
  /** Trumpfstärke, -1 = kein Trumpf. */
  function trumpPower(card, m) {
    const s = card[0];
    const r = card[1];
    if (m === 'J' || m === 'Q') return r === m ? 20 + SUIT_POWER[s] : -1;
    if (r === 'Q') return 20 + SUIT_POWER[s];
    if (r === 'J') return 10 + SUIT_POWER[s];
    return s === m ? PLAIN_POWER[r] : -1;
  }
  /** Farbgruppe zum Bedienen: 'T' oder die Farbe. */
  const group = (card, m) => (trumpPower(card, m) >= 0 ? 'T' : suit(card));
  /** Alle Trümpfe des Spiels von oben nach unten. */
  const trumpList = (state) => {
    const m = mode(state);
    return deckOf(state.size).filter((c) => trumpPower(c, m) >= 0).sort((a, b) => trumpPower(b, m) - trumpPower(a, m));
  };
  const deckOf = (size) => kit.buildDeck({ suits: kit.SUITS, ranks: size === 6 ? ['9', 'T', 'J', 'Q', 'K', 'A'] : ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] });

  function trickWinner(state, trick) {
    const m = mode(state);
    const strength = (card, lead) => {
      const t = trumpPower(card, m);
      if (t >= 0) return 50 + t;
      return trumpPower(lead, m) < 0 && suit(card) === suit(lead) ? PLAIN_POWER[rank(card)] : -1;
    };
    return trick[kit.trickWinner(trick.map((x) => x.card), strength)].seat;
  }

  /* ---------------------------------------------------------------- */
  /* Ruf-Ass                                                           */
  /* ---------------------------------------------------------------- */
  const calledAce = (state) => (state.game && state.game.type === 'ruf' ? `${state.game.suit}A.0` : null);
  /** Wurde die Ruffarbe in einem früheren Stich schon angespielt? */
  function searched(state) {
    const m = mode(state);
    const before = state.log.length - state.trick.length;
    for (let i = 0; i < before; i += 4) if (group(state.log[i].card, m) === state.game.suit) return true;
    return false;
  }
  /** Zum Davonlaufen braucht man das Ass und drei weitere Karten der Ruffarbe, mit kurzer Karte zwei. */
  const runNeeds = (state) => (state.size === 6 ? 3 : 4);
  /** Sitz mit dem Ruf-Ass (Hand oder gespielt), null außerhalb des Rufspiels. */
  function partnerOf(state) {
    const ace = calledAce(state);
    if (!ace) return null;
    const x = state.log.find((e) => e.card === ace);
    return x ? x.seat : SEATS.find((s) => state.hands[s].includes(ace));
  }
  /** Mitspieler, sobald der ganze Tisch ihn kennt: Das Ass ist gefallen, oder jemand ist davongelaufen. */
  function publicPartner(state) {
    const ace = calledAce(state);
    if (!ace) return null;
    const { log } = state;
    const m = mode(state);
    for (let i = 0; i < log.length; i += 4) {
      const at = log.slice(i, i + 4);
      const x = at.find((e) => e.card === ace);
      if (x) return x.seat;
      // Ruffarbe angespielt, alle haben zugegeben, kein Ass: Dann hat es der Ausspieler selbst.
      if (at.length === 4 && group(at[0].card, m) === state.game.suit) return at[0].seat;
    }
    return null;
  }

  function playable(state, seat) {
    const hand = state.hands[seat];
    const m = mode(state);
    const ace = calledAce(state);
    const bound = ace && hand.includes(ace) && !searched(state);
    if (!state.trick.length) {
      if (!bound) return hand;
      // Unter dem Ruf-Ass darf nur ausspielen, wer davonlaufen kann.
      const own = hand.filter((c) => group(c, m) === state.game.suit);
      return own.length >= runNeeds(state) ? hand : hand.filter((c) => c === ace || !own.includes(c));
    }
    const lead = group(state.trick[0].card, m);
    if (bound && lead === state.game.suit) return [ace];
    const must = hand.filter((c) => group(c, m) === lead);
    if (must.length) return must;
    return bound && hand.length > 1 ? hand.filter((c) => c !== ace) : hand;
  }

  /** Farben, die man rufen darf: Ass nicht auf der Hand, aber mindestens eine andere Karte dieser Farbe. */
  const callable = (hand) => CALLABLE.filter((s) => !hand.includes(`${s}A.0`) && hand.some((c) => suit(c) === s && rank(c) !== 'Q' && rank(c) !== 'J'));

  /** Trumpf nach Stärke, dann die Farben möglichst abwechselnd schwarz und rot, je Farbe absteigend. */
  function sortHand(hand, m) {
    const trumps = hand.filter((c) => trumpPower(c, m) >= 0).sort((a, b) => trumpPower(b, m) - trumpPower(a, m));
    const by = (s) => hand.filter((c) => trumpPower(c, m) < 0 && suit(c) === s).sort((a, b) => PLAIN_POWER[rank(b)] - PLAIN_POWER[rank(a)]);
    const black = ['C', 'S'].map(by).filter((l) => l.length);
    const red = ['H', 'D'].map(by).filter((l) => l.length);
    const [first, second] = red.length > black.length ? [red, black] : [black, red];
    const out = trumps;
    for (let i = 0; i < 2; i++) { if (first[i]) out.push(...first[i]); if (second[i]) out.push(...second[i]); }
    return out;
  }

  /** Farben, die ein Sitz nachweislich nicht mehr hat (nicht bedient). */
  function voids(state) {
    const m = mode(state);
    const out = SEATS.map(() => ({}));
    let lead = null;
    state.log.forEach((x, i) => {
      const g = group(x.card, m);
      if (i % 4 === 0) lead = g;
      else if (g !== lead) out[x.seat][lead] = true;
    });
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Parteien                                                          */
  /* ---------------------------------------------------------------- */
  /** Gehört der Sitz zur Spielerpartei? (Wahrheit, nur für eigene Karten und die Abrechnung) */
  const isDeclarer = (state, seat) => seat === state.game.seat || (state.game.type === 'ruf' && seat === partnerOf(state));
  /** Was der ganze Tisch weiß: true Spielerpartei, false Gegenspieler, null offen. */
  function publicSides(state) {
    const g = state.game;
    if (!g || g.type === 'ramsch') return [null, null, null, null];
    if (g.type !== 'ruf') return SEATS.map((s) => s === g.seat);
    const p = state.phase === 'end' ? partnerOf(state) : publicPartner(state);
    if (p !== null) return SEATS.map((s) => s === g.seat || s === p);
    return SEATS.map((s) => (s === g.seat ? true : s === state.stoss ? false : null));
  }
  const pair = (state, side) => SEATS.filter((s) => isDeclarer(state, s) === side).sort((a, b) => (b === state.game.seat) - (a === state.game.seat)).map((s) => `{s${s}}`).join(', ');

  /* ---------------------------------------------------------------- */
  /* Stoß und Re                                                       */
  /* ---------------------------------------------------------------- */
  /** Gegenspieler dürfen Stoß geben, solange sie noch keine Karte gespielt haben. Danach darf der Spieler bis zu seiner zweiten Karte Re sagen. */
  function doubling(state, seat) {
    if (state.phase !== 'play' || state.trick.length === 4 || !state.opt.stoss || state.muss !== null) return [];
    const g = state.game;
    if (g.type === 'ramsch') return [];
    const had = state.size - state.hands[seat].length;
    if (state.stoss === null && had === 0 && !isDeclarer(state, seat)) {
      return [{ id: 'stoss', label: { de: 'Stoß geben (doppelt)', en: 'Double (Stoß)' }, tone: 'red', quiet: true }];
    }
    if (state.stoss !== null && !state.re && seat === g.seat && had < 2) {
      return [{ id: 're', label: { de: 'Re geben (noch mal doppelt)', en: 'Redouble (Re)' }, tone: 'red', quiet: true }];
    }
    return [];
  }

  /* ---------------------------------------------------------------- */
  /* Abrechnung                                                        */
  /* ---------------------------------------------------------------- */
  /** Laufende: ununterbrochene Reihe der höchsten Trümpfe bei einer Partei. */
  function runners(state) {
    const g = state.game;
    const owner = {};
    SEATS.forEach((s) => state.hands[s].forEach((c) => { owner[c] = s; }));
    for (const x of state.log) owner[x.card] = x.seat;
    const list = trumpList(state);
    const side = isDeclarer(state, owner[list[0]]);
    const max = g.type === 'solo' ? state.size : list.length;
    let n = 0;
    while (n < max && isDeclarer(state, owner[list[n]]) === side) n++;
    return n >= (g.type === 'wenz' || g.type === 'geier' ? 2 : 3) ? { n, side } : { n: 0, side };
  }

  /**
   * Abrechnung nach dem Tarif des BSV (4.2.3), eine Zähleinheit = ein Punkt.
   * r: { type, tout, eyes, tricks (der Spielerpartei), size, runs, stoss, re, legt, muss }
   * Ergebnis: won, steps (Rechenweg), value (Punkte je Gegenüber).
   */
  function settle(r) {
    const steps = [];
    let value = 0;
    const add = (n, de, en) => { value += n; steps.push({ label: { de, en }, value: steps.length ? `+${n}` : `${n}` }); };
    const times = (n, de, en) => { value *= n; steps.push({ label: { de, en }, value: `× ${n}` }); };
    const all = r.tricks === r.size;
    const won = r.type === 'sie' || (r.tout ? all : r.eyes >= (r.muss ? 60 : 61));
    add(BASE[r.type], r.type === 'ruf' ? 'Grundtarif Rufspiel' : 'Grundtarif Einzelspiel', r.type === 'ruf' ? 'Base rate Rufspiel' : 'Base rate solo game');
    if (r.type !== 'sie' && !r.tout) {
      const least = r.muss ? 30 : 31; // so viele Augen braucht die Spielerpartei, um aus dem Schneider zu sein
      if (r.eyes < least || 120 - r.eyes < 61 - least) add(1, 'Schneider', 'Schneider');
      if (all || r.tricks === 0) add(1, 'Schwarz', 'Schwarz');
    }
    if (r.runs) add(r.runs, `${r.runs} Laufende`, `${r.runs} runners`);
    if (r.type === 'sie') times(4, 'Sie', 'Sie');
    if (r.tout) times(2, 'Tout', 'Tout');
    if (r.stoss) times(2, 'Stoß', 'Double (Stoß)');
    if (r.re) times(2, 'Re', 'Redouble (Re)');
    if (r.legt) times(2 ** r.legt, r.legt === 1 ? 'Einmal gelegt' : `${r.legt} mal gelegt`, r.legt === 1 ? 'One coin laid' : `${r.legt} coins laid`);
    return { won, steps, value };
  }

  /** Ramsch: Wer verliert? Augen, dann Stiche, dann Trümpfe im Stichhaufen, dann der höchste davon. */
  function ramschLoser(state) {
    const m = mode(state);
    const pile = SEATS.map(() => []);
    state.log.forEach((x, i) => pile[state.winners[Math.floor(i / 4)]].push(x.card));
    const marks = SEATS.map((s) => {
      const t = pile[s].map((c) => trumpPower(c, m)).filter((p) => p >= 0);
      return [state.eyes[s], state.tricks[s], t.length, Math.max(-1, ...t)];
    });
    const order = SEATS.map((i) => (state.first + i) % 4);
    return order.reduce((a, b) => { const k = [0, 1, 2, 3].find((i) => marks[a][i] !== marks[b][i]); return k !== undefined && marks[b][k] > marks[a][k] ? b : a; });
  }
  function ramschResult(state) {
    const legt = state.legt.filter(Boolean).length;
    const lines = [];
    const sweep = state.foul != null ? undefined : SEATS.find((s) => state.tricks[s] === state.size);
    const factor = 2 ** legt;
    const legen = () => { if (legt) lines.push({ label: legt === 1 ? { de: 'Einmal gelegt', en: 'One coin laid' } : { de: `${legt} mal gelegt`, en: `${legt} coins laid` }, value: `× ${factor}` }); };
    if (sweep !== undefined) {
      lines.push({ label: { de: 'Durchmarsch, wie ein Solo mit Schwarz', en: 'Took every trick, like a solo with Schwarz' }, value: '7' });
      legen();
      return {
        points: SEATS.map((s) => (s === sweep ? 21 : -7) * factor), winners: [sweep], totalSeat: sweep, total: String(21 * factor),
        title: { de: `Durchmarsch von {s${sweep}}`, en: `{s${sweep}} took every trick` },
        lines: lines.concat({ label: { de: 'Drei Gegner zahlen', en: 'Three opponents pay' }, value: '× 3' }),
      };
    }
    const loser = state.foul ?? ramschLoser(state);
    const maids = SEATS.filter((s) => state.tricks[s] === 0).length;
    const value = 2 ** maids * factor;
    lines.push({ label: { de: 'Grundtarif', en: 'Base rate' }, value: '1' });
    if (maids) lines.push({ label: maids === 1 ? { de: 'Eine Jungfrau (kein Stich)', en: 'One player without a trick' } : { de: 'Zwei Jungfrauen (kein Stich)', en: 'Two players without a trick' }, value: `× ${2 ** maids}` });
    legen();
    lines.push({ label: { de: 'An drei Gegner', en: 'To three opponents' }, value: '× 3' });
    return {
      points: SEATS.map((s) => (s === loser ? -3 : 1) * value), winners: SEATS.filter((s) => s !== loser), totalSeat: loser, total: `−${3 * value}`,
      title: { de: `Ramsch: Die meisten Augen (${state.eyes[loser]}) hat {s${loser}}`, en: `Ramsch: most points (${state.eyes[loser]}) for {s${loser}}` }, lines,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Geben und Ansagen                                                 */
  /* ---------------------------------------------------------------- */
  function deal(state, ctx) {
    const cards = kit.shuffle(deckOf(state.size), ctx.rng);
    state.hands = SEATS.map((s) => cards.slice(s * state.size, (s + 1) * state.size));
    state.bids = [null, null, null, null];
    state.legt = [null, null, null, null];
    state.choosing = false;
    state.tout = false;
    state.turn = state.first;
    ctx.emit({ type: 'deal' });
    if (state.opt.legen) state.phase = 'legen'; else openBidding(state, ctx);
  }
  /** Nach dem Aufnehmen: Alle acht Ober und Unter auf einer Hand sind ein Sie, das gewinnt sofort. */
  function openBidding(state, ctx) {
    const seat = state.size === 8 ? SEATS.find((s) => state.hands[s].every((c) => rank(c) === 'Q' || rank(c) === 'J')) : undefined;
    if (seat === undefined) { state.phase = 'ansage'; return; }
    state.phase = 'sie';
    state.game = { type: 'sie', suit: null, tout: false, seat };
    ctx.emit({ type: 'say', sound: 'done', seat, text: { de: 'Sie!', en: 'Sie!' } });
  }

  /** Welche Rangstufen gibt es an diesem Tisch? */
  const ladder = (state) => Object.keys(HEIGHT).filter((k) => state.opt.geier || !k.startsWith('geier')).map((k) => HEIGHT[k]).sort((a, b) => a - b);
  /** So hoch muss ein Spiel mindestens sein. Jedes „Ich spiele auch“ verspricht eine Stufe mehr als das davor. */
  function least(state) {
    const n = state.bids.filter((b) => b && b !== 'weiter').length;
    return ladder(state)[Math.min(n, ladder(state).length - 1)];
  }
  /** Spiele, die ein Sitz jetzt nennen darf, ohne Rücksicht auf den Tout-Schalter. */
  function choices(state, seat) {
    const calls = callable(state.hands[seat]).map((s) => `ruf:${s}`);
    const alone = [...(state.opt.geier ? ['geier'] : []), 'wenz', ...SOLO_SUITS.map((s) => `solo:${s}`)];
    if (state.muss !== null) return calls.length ? calls : alone;
    const min = least(state);
    return [...calls, ...alone, ...alone.map((g) => `${g}+`)].filter((g) => height(g) >= min);
  }

  /** Alle haben sich gemeldet: Das höchste Spiel gilt, bei Gleichstand der frühere Sitz. */
  function resolveBids(state, ctx) {
    const order = SEATS.map((i) => (state.first + i) % 4).filter((s) => state.bids[s] !== 'weiter');
    if (!order.length) { allPassed(state, ctx); return; }
    const seat = order.reduce((a, b) => (height(state.bids[b]) > height(state.bids[a]) ? b : a));
    begin(state, parse(state.bids[seat], seat), ctx);
    // Übertrumpfte Ansagen bleiben geheim: Der Inhalt wird vergessen.
    state.bids = state.bids.map((b, s) => (b === 'weiter' || s === seat ? b : 'spielt'));
  }
  function allPassed(state, ctx) {
    if (state.opt.weiter === 'ramsch') {
      begin(state, { type: 'ramsch', suit: null, tout: false, seat: null }, ctx);
    } else if (state.opt.weiter === 'muss') {
      state.muss = SEATS.find((s) => state.hands[s].includes('CQ.0'));
      state.turn = state.muss;
      state.choosing = true;
      state.bids[state.muss] = null;
      ctx.emit({ type: 'say', sound: 'announce', seat: state.muss, text: { de: 'Dann muss ich!', en: 'Then I must!' } });
    } else state.phase = 'neu';
  }
  function begin(state, game, ctx) {
    state.game = game;
    state.phase = 'play';
    state.choosing = false;
    state.tout = false;
    state.turn = state.first;
    if (game.type === 'ramsch') return;
    const text = game.type === 'ruf' ? { de: `Auf das ${aceName(game.suit).de}!`, en: `Calling the ${aceName(game.suit).en}!` } : { de: `${gameName(game).de}!`, en: `${gameName(game).en}!` };
    ctx.emit({ type: 'say', seat: game.seat, sound: 'announce', text });
  }

  /** Unabhängige Kopie. Schneller als clone(); die Einträge im Verlauf ändern sich nie. */
  const copy = (state) => ({
    ...state, opt: { ...state.opt }, hands: state.hands.map((h) => h.slice()), bids: state.bids.slice(), legt: state.legt.slice(), game: state.game && { ...state.game },
    trick: state.trick.slice(), log: state.log.slice(), winners: state.winners.slice(), eyes: state.eyes.slice(), tricks: state.tricks.slice(),
  });

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  const order = (m) => (m === 'J' ? { de: 'nur die vier Buben', en: 'only the four jacks' }
    : m === 'Q' ? { de: 'nur die vier Damen', en: 'only the four queens' }
      : { de: `erst die vier Damen, dann die vier Buben, dann ${SUIT_NAMES[m].de}`, en: `first the four queens, then the four jacks, then ${lower(SUIT_NAMES[m].en)}` });

  /** Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt. */
  function tip(state, seat) {
    const { phase, game, trick } = state;
    const hand = state.hands[seat];
    const m = mode(state);
    if (phase === 'legen') return { de: 'Lohnt sich mit drei oder vier Trümpfen. Es gilt für alle am Tisch, auch wenn du verlierst.', en: 'Worth it with three or four trumps. It counts for the whole table, even if you lose.' };
    if (phase === 'ansage') {
      if (state.muss !== null) return callable(hand).length ? { de: 'Beim Muss-Spiel genügen dir und deinem Mitspieler schon 60 Augen.', en: 'In a forced game you and your partner need only 60 points.' } : { de: 'Du kannst kein Ass rufen. Deshalb musst du allein spielen.', en: 'There is no ace you can call, so you must play alone.' };
      if (state.choosing) {
        if (state.tout) return { de: 'Tout heißt: Du willst jeden einzelnen Stich machen. Das zählt doppelt.', en: 'Tout means you intend to win every single trick. It counts double.' };
        const none = callable(hand).length ? null : CALLABLE.every((s) => hand.includes(`${s}A.0`)) ? { de: 'Du hast alle drei Asse selbst', en: 'You hold all three aces yourself' } : { de: 'Zu keinem fremden Ass hast du eine passende Karte', en: 'You have no matching card for any ace you could call' };
        if (none && least(state) === 1) return { de: `${none.de}, deshalb geht kein Rufspiel. Allein spielen kannst du aber.`, en: `${none.en}, so there is no Rufspiel. You can still play alone.` };
        if (state.opt.geier && least(state) > 1) return { de: 'Im Wenz sind nur die vier Buben Trumpf, im Geier nur die vier Damen. Im Solo kommt eine ganze Farbe dazu.', en: 'In a Wenz only the four jacks are trumps, in a Geier only the four queens. A solo adds a whole suit.' };
        return least(state) === 1 ? { de: 'Beim Rufspiel wird der Besitzer des gerufenen Asses dein Mitspieler. Wenz und Solo spielst du allein gegen drei.', en: 'In a Rufspiel the holder of the called ace becomes your partner. Wenz and solo are you alone against three.' } : { de: 'Im Wenz sind nur die vier Buben Trumpf. Im Solo sind es Damen, Buben und eine Farbe deiner Wahl.', en: 'In a Wenz only the four jacks are trumps. In a solo it is queens, jacks and a suit of your choice.' };
      }
      const n = hand.filter((c) => trumpPower(c, 'H') >= 0).length;
      if (least(state) > 1) return { de: 'Schon jemand spielt. Du kommst nur mit einem höheren Spiel dran: Wenz, Solo oder Tout.', en: 'Someone is already playing. You need a higher game: Wenz, solo or Tout.' };
      return { de: `Trumpf sind Damen, Buben und Herz. Du hast ${n}. Ab ${state.size === 6 ? 'vier' : 'fünf'} lohnt sich ein Rufspiel, am besten sind hohe Damen dabei.`, en: `Trumps are queens, jacks and hearts. You hold ${n}. With ${state.size === 6 ? 'four' : 'five'} or more a Rufspiel is worth a try, ideally with high queens.` };
    }
    if (phase !== 'play') return null;
    const { suit: called } = game;
    const ace = calledAce(state);
    const mine = game.type !== 'ramsch' && isDeclarer(state, seat);
    if (game.type === 'ramsch') return trick.length ? { de: 'Wirf hohe Karten in Stiche, die ein anderer bekommt. Wer die meisten Augen hat, verliert.', en: 'Throw high cards into tricks that someone else wins. Whoever has the most points loses.' } : { de: 'Im Ramsch willst du keine Augen. Spiel kleine Karten aus.', en: 'In Ramsch you do not want points. Lead low cards.' };
    if (!trick.length) {
      if (ace && hand.includes(ace) && !searched(state) && hand.filter((c) => group(c, m) === called).length >= runNeeds(state)) return { de: 'Du darfst davonlaufen: Spiel eine kleine Karte der Ruffarbe, dann muss dein Ass nicht fallen.', en: 'You may run away: lead a low card of the called suit and your ace need not fall.' };
      const own = hand.filter((c) => trumpPower(c, m) >= 0).length;
      const out = kit.sum(state.hands, (h) => h.filter((c) => trumpPower(c, m) >= 0).length) + state.log.filter((x) => trumpPower(x.card, m) >= 0).length;   // so viele Trümpfe gibt es
      const gone = own + state.log.filter((x) => trumpPower(x.card, m) >= 0).length === out;
      if (gone) return { de: 'Die anderen haben keinen Trumpf mehr. Jetzt gewinnen deine hohen Karten jeden Stich ihrer Farbe.', en: 'The others have no trumps left. Your high cards now win every trick in their suit.' };
      if (mine && !own) return { de: 'Trumpf hast du keinen mehr. Spiel deine Asse und langen Farben.', en: 'You are out of trumps. Lead your aces and long suits.' };
      if (mine) return { de: 'Als Spielerpartei ziehst du Trumpf. So nimmst du den Gegnern das Stechen.', en: 'On the declaring side you draw trumps, so the opponents cannot ruff.' };
      if (ace && !searched(state)) return { de: 'Als Gegenspieler suchst du das Ruf-Ass: Spiel die Ruffarbe an, dann muss es fallen.', en: 'As an opponent you search for the called ace: lead that suit and it has to appear.' };
      return { de: 'Als Gegenspieler spielst du lieber Farben als Trumpf an. Asse bringen früh sichere Augen.', en: 'As an opponent lead plain suits rather than trumps. Aces bring safe points early.' };
    }
    const g = group(trick[0].card, m);
    if (ace && hand.includes(ace) && !searched(state) && g === called) return { de: 'Wird die Ruffarbe angespielt, muss das gerufene Ass sofort fallen.', en: 'When the called suit is led, the called ace has to be played at once.' };
    const free = !hand.some((c) => group(c, m) === g);
    if (free && !hand.some((c) => trumpPower(c, m) >= 0)) return { de: 'Diesen Stich kannst du nicht gewinnen. Dem Partner gibst du Augen, den anderen etwas Kleines.', en: 'You cannot win this trick. Give points to your partner, but only small cards to the others.' };
    if (free) return { de: 'Ohne passende Farbe darfst du stechen. Gehört der Stich deinem Partner, wirf Augen hinein. Das heißt schmieren.', en: 'Without that suit you may trump. If your partner owns the trick, throw in points instead.' };
    if (g === 'T') return { de: `Trumpf von oben: ${order(m).de}. Bei Damen und Buben zählt die Farbe: Kreuz, Pik, Herz, Karo.`, en: `Trumps from the top: ${order(m).en}. Among queens and jacks the suits rank clubs, spades, hearts, diamonds.` };
    return m === 'J' || m === 'Q' ? { de: 'Bedienen heißt: dieselbe Farbe legen. Die Zehn schlägt den König.', en: 'You must follow suit. The ten beats the king.' } : { de: 'Bedienen heißt: dieselbe Farbe legen. Damen und Buben sind immer Trumpf und bedienen keine Farbe.', en: 'You must follow suit. Queens and jacks are always trumps and never follow a plain suit.' };
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, card] = actionId.split(/:(.*)/);
    if (verb === 'legen') return { de: 'deine ersten Karten sind stark', en: 'your first cards are strong' };
    if (verb === 'nicht') return { de: 'deine ersten Karten sind zu schwach', en: 'your first cards are too weak' };
    if (verb === 'weiter') return { de: 'dein Blatt ist dafür zu schwach', en: 'your hand is too weak for that' };
    if (verb === 'spielen') return { de: 'dein Blatt ist gut genug', en: 'your hand is good enough' };
    if (verb === 'ruf') return { de: 'von dieser Farbe hast du am wenigsten zu verlieren', en: 'you have the least to lose in this suit' };
    if (verb === 'tout' || verb.endsWith('+') || (card && card.endsWith('+'))) return { de: 'du kannst alle Stiche machen', en: 'you can win every trick' };
    if (verb === 'solo' || verb === 'wenz' || verb === 'geier') return { de: 'so sind deine Trümpfe am stärksten', en: 'this makes your trumps strongest' };
    if (verb === 'stoss' || verb === 're') return { de: 'du stehst gut, das Spiel zählt dann doppelt', en: 'you are doing well, and the game then counts double' };
    if (verb !== 'karte') return null;
    const { trick, game } = state;
    const m = mode(state);
    const ace = calledAce(state);
    const legal = playable(state, seat);
    if (legal.length === 1) return card === ace && state.hands[seat].length > 1 && trick.length && group(trick[0].card, m) === game.suit ? { de: 'das gerufene Ass muss jetzt fallen', en: 'the called ace has to fall now' } : { de: 'etwas anderes darfst du nicht spielen', en: 'it is the only card you may play' };
    const isT = trumpPower(card, m) >= 0;
    if (game.type === 'ramsch') {
      const after = trickWinner(state, trick.concat({ seat, card }));
      if (!trick.length && (isT || eyes(card) >= 4)) return state.log.length < 12 ? { de: 'früh liegen meist noch wenige Augen im Stich', en: 'early on a trick rarely holds many points' } : { de: 'die übrigen Karten sind noch gefährlicher', en: 'your other cards are even riskier' };
      if (!trick.length) return { de: 'damit holst du dir wahrscheinlich keinen Stich', en: 'this is unlikely to win you a trick' };
      return after === seat ? { de: 'der Stich ist hier nicht teuer', en: 'this trick costs you little' } : eyes(card) >= 10 ? { de: 'so wirst du Augen los', en: 'this gets rid of points' } : { de: 'den Stich überlässt du anderen', en: 'you leave this trick to others' };
    }
    const mine = isDeclarer(state, seat);
    if (!trick.length) {
      if (card === ace) return { de: 'so weiß dein Mitspieler, dass ihr zusammengehört', en: 'this tells your partner that you belong together' };
      if (ace && !searched(state) && group(card, m) === game.suit) return mine && seat !== game.seat ? { de: 'so läufst du mit dem Ass davon', en: 'this way you run away with the ace' } : { de: 'so muss das Ruf-Ass fallen', en: 'this forces the called ace out' };
      if (isT) return mine ? { de: 'so ziehst du den Gegnern Trumpf', en: 'this draws the opponents’ trumps' } : { de: 'damit gibst du am wenigsten preis', en: 'this gives the least away' };
      if (rank(card) === 'A') return { de: 'das Ass bringt früh sichere Augen', en: 'the ace brings safe points early' };
      return { de: 'damit gibst du wenig preis', en: 'this gives little away' };
    }
    const all = trick.concat({ seat, card });
    const w = trickWinner(state, all);
    const pts = sum(all, (x) => eyes(x.card));
    if (w === seat) return trick.length === 3 ? { de: `damit holst du ${pts} Augen`, en: `this wins ${pts} card points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
    const known = publicSides(state);
    const friend = known[w] !== null ? known[w] === mine : seat !== game.seat && mine ? w === game.seat : null;
    if (friend && eyes(card) >= 4) return { de: 'dein Partner liegt vorn, gib ihm Augen', en: 'your partner is winning, add card points' };
    if (friend) return { de: 'dein Partner liegt schon vorn', en: 'your partner is already winning' };
    return eyes(card) >= 10 ? { de: 'den Stich holt wohl noch dein Partner', en: 'your partner will probably still win this trick' } : { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
  }

  function makePrompt(state, seat, active) {
    const { phase, game, trick } = state;
    const me = seat >= 0 && (Array.isArray(active) ? active.includes(seat) : active === seat);
    const m = mode(state);
    if (phase === 'legen') return me ? { de: `Das sind deine ersten ${state.size / 2} Karten. Willst du legen und das Spiel verdoppeln?`, en: `These are your first ${state.size / 2} cards. Lay a coin to double the deal?` } : { de: 'Die anderen überlegen, ob sie legen', en: 'The others decide whether to lay a coin' };
    if (phase === 'neu') return { de: 'Alle sagen weiter. Es wird neu gegeben', en: 'Everyone passed. The cards are dealt again' };
    if (phase === 'sie') return { de: `{s${game.seat}} hat alle vier Damen und alle vier Buben: Sie!`, en: `{s${game.seat}} holds all four queens and all four jacks: Sie!` };
    if (phase === 'end') return { de: 'Spiel beendet', en: 'Deal over' };
    if (phase === 'ansage') {
      if (!me) return state.muss !== null ? { de: `{s${active}} muss spielen und wählt ein Spiel`, en: `{s${active}} must play and chooses a game` } : { de: `{s${active}} prüft das Blatt`, en: `{s${active}} checks their hand` };
      if (state.muss !== null) return callable(state.hands[seat]).length ? { de: 'Alle sagen weiter. Mit Kreuz-Dame musst du spielen: Welches Ass rufst du?', en: 'Everyone passed. With the queen of clubs you must play: which ace do you call?' } : { de: 'Alle sagen weiter. Mit Kreuz-Dame musst du spielen: Wähle ein Spiel', en: 'Everyone passed. With the queen of clubs you must play: choose a game' };
      if (state.choosing) return state.tout ? { de: 'Tout: Du musst alle Stiche machen. Welches Spiel?', en: 'Tout: you must win every trick. Which game?' } : { de: 'Was willst du spielen?', en: 'What do you want to play?' };
      const others = SEATS.map((i) => (state.first + i) % 4).filter((s) => state.bids[s] && state.bids[s] !== 'weiter');
      if (others.length) return { de: `{s${others.at(-1)}} spielt. Hast du ein höheres Spiel oder sagst du weiter?`, en: `{s${others.at(-1)}} wants to play. Do you have a higher game, or do you pass?` };
      return { de: 'Willst du spielen oder sagst du weiter?', en: 'Do you want to play, or do you pass?' };
    }
    if (trick.length === 4) {
      const w = trickWinner(state, trick);
      const gain = sum(trick, (x) => eyes(x.card));
      return w === seat ? { de: `Dein Stich mit ${gain} Augen`, en: `Your trick, ${gain} points` } : { de: `Stich für {s${w}}: ${gain} Augen`, en: `{s${w}} takes the trick, ${gain} points` };
    }
    if (!me) {
      const d = seat >= 0 ? doubling(state, seat) : [];
      if (d.length && d[0].id === 're') return { de: `Stoß von {s${state.stoss}}! {s${active}} ist dran, du darfst Re geben`, en: `Doubled by {s${state.stoss}}! {s${active}} to play, you may redouble` };
      return { de: `{s${active}} ist dran`, en: `{s${active}} to play` };
    }
    const hand = state.hands[seat];
    const ace = calledAce(state);
    const bound = ace && hand.includes(ace) && !searched(state);
    if (!trick.length) {
      if (bound && hand.length > 1) {
        const own = hand.filter((c) => group(c, m) === game.suit).length;
        const s = SUIT_NAMES[game.suit];
        if (own >= runNeeds(state)) return { de: `Du spielst aus. Mit ${own} Karten in ${s.de} darfst du unter dem Ass davonlaufen`, en: `You lead. With ${own} ${lower(s.en)} you may run away under the ace` };
        if (own > 1) return { de: `Du spielst aus. In ${s.de} darfst du nur das Ass bringen`, en: `You lead. In ${lower(s.en)} you may only lead the ace` };
      }
      return { de: 'Du spielst aus', en: 'You lead' };
    }
    const g = group(trick[0].card, m);
    if (bound && g === game.suit) return { de: `${SUIT_NAMES[g].de} ist angespielt: Dein ${aceName(g).de} muss fallen`, en: `${SUIT_NAMES[g].en} are led: your ${aceName(g).en} has to fall` };
    const what = g === 'T' ? { de: 'Trumpf', en: 'trumps' } : { de: SUIT_NAMES[g].de, en: lower(SUIT_NAMES[g].en) };
    if (hand.some((c) => group(c, m) === g)) return { de: `Du bist dran: ${what.de} bedienen`, en: `Your turn: follow ${what.en}` };
    const keep = bound && hand.length > 1 ? { de: '. Das Ruf-Ass bleibt noch auf der Hand', en: '. The called ace stays in your hand' } : { de: '', en: '' };
    if (g !== 'T' && hand.some((c) => trumpPower(c, m) >= 0)) return { de: `Kein ${what.de}: Stich mit Trumpf oder wirf ab${keep.de}`, en: `No ${what.en}: take it with a trump or discard${keep.en}` };
    return keep.de ? { de: `Kein ${what.de}: Wirf eine Karte ab${keep.de}`, en: `No ${what.en}: discard a card${keep.en}` } : { de: `Kein ${what.de}: Du darfst jede Karte spielen`, en: `No ${what.en}: play any card` };
  }

  /* ---------------------------------------------------------------- */
  return {
    explain,

    /** Für Tests und Werkzeuge: Abrechnung ohne Spielzustand. */
    settle,

    setup(ctx) {
      const o = ctx.options;
      const state = {
        phase: 'ansage', dealer: ctx.dealer, first: (ctx.dealer + 1) % 4, size: o.kurz ? 6 : 8,
        opt: { weiter: o.weiter || 'neu', geier: !!o.geier, legen: !!o.legen, stoss: o.stoss !== false },
        hands: [], turn: 0, bids: [], legt: [], choosing: false, tout: false, muss: null, game: null,
        trick: [], log: [], winners: [], eyes: [0, 0, 0, 0], tricks: [0, 0, 0, 0], stoss: null, re: false,
      };
      deal(state, ctx);
      return state;
    },

    turn(state) {
      if (state.phase === 'legen') return SEATS.filter((s) => state.legt[s] === null);
      if (state.phase === 'ansage') return state.turn;
      return state.phase === 'play' && state.trick.length < 4 ? state.turn : null;
    },

    auto(state) {
      if (state.phase === 'neu') return { id: 'neu', delay: 2200 };
      if (state.phase === 'sie') return { id: 'sie', delay: 3500 };
      return state.phase === 'play' && state.trick.length === 4 ? { id: 'einsammeln', delay: 1300 } : null;
    },

    legal(state, seat) {
      if (state.phase === 'legen') {
        if (state.legt[seat] !== null) return [];
        return [
          { id: 'legen', label: { de: 'Legen (doppelt)', en: 'Lay a coin (double)' }, tone: 'red' },
          { id: 'nicht', label: { de: 'Nicht legen', en: 'No coin' }, tone: 'muted', pace: 0.6 },
        ];
      }
      if (state.phase === 'ansage') {
        if (seat !== state.turn) return [];
        const list = choices(state, seat);
        if (!state.choosing) {
          const also = least(state) > 1;
          return [
            { id: 'weiter', label: { de: 'Weiter', en: 'Pass' }, tone: 'muted', pace: 0.7 },
            { id: 'spielen', label: also ? { de: 'Ich spiele auch …', en: 'I play too …' } : { de: 'Ich spiele …', en: 'I play …' }, tone: 'gold' },
          ];
        }
        const out = [];
        const calling = { de: 'Rufspiel auf das Ass von', en: 'Rufspiel, calling the ace of' };
        // Knöpfe ohne Überschrift stehen zuletzt. Mehr Überschriften passen im flachen Querformat nicht.
        const rest = [];
        for (const id of list) {
          const g = parse(id);
          if (g.tout !== state.tout) continue;
          if (g.type === 'ruf') out.push({ id, label: SUIT_NAMES[g.suit], icon: g.suit, group: calling });
          else if (g.type === 'solo') out.push({ id, label: SUIT_NAMES[g.suit], icon: g.suit, group: { de: 'Solo mit Trumpf', en: 'Solo with trumps' } });
          else rest.push({ id, label: gameName(g), tone: 'blue' });
        }
        if (state.muss === null) {
          // Ist nur noch ein Tout hoch genug, gibt es nichts umzuschalten.
          if (list.some((id) => id.endsWith('+')) && list.some((id) => !id.endsWith('+'))) rest.push({ id: 'tout', label: { de: 'Tout: alle Stiche', en: 'Tout: every trick' }, selected: state.tout, tone: 'red' });
          rest.push({ id: 'zurueck', label: { de: 'Zurück', en: 'Back' }, tone: 'muted' });
        }
        return out.concat(rest);
      }
      if (state.phase !== 'play' || state.trick.length === 4) return [];
      const cards = seat === state.turn ? playable(state, seat).map((card) => ({ id: `karte:${card}`, card })) : [];
      return cards.concat(doubling(state, seat));
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(/:(.*)/);

      if (state.phase === 'legen') {
        state.legt[seat] = verb === 'legen';
        if (verb === 'legen') ctx.emit({ type: 'say', sound: 'stake', seat, text: { de: 'Ich lege!', en: 'I lay a coin!' } });
        if (state.legt.every((x) => x !== null)) openBidding(state, ctx);
        return;
      }

      if (state.phase === 'neu') {
        // Turnierregel des BSV (5.2.5): Derselbe Geber gibt noch einmal.
        deal(state, ctx);
        return;
      }
      if (state.phase === 'sie') { state.phase = 'end'; return; }

      if (state.phase === 'ansage') {
        if (verb === 'spielen') { state.choosing = true; state.tout = least(state) > HEIGHT.solo; return; }
        if (verb === 'zurueck') { state.choosing = false; state.tout = false; return; }
        if (verb === 'tout') { state.tout = !state.tout; return; }
        const also = least(state) > 1;
        state.choosing = false;
        state.tout = false;
        state.bids[seat] = actionId;
        if (state.muss !== null) { begin(state, parse(actionId, seat), ctx); return; }
        ctx.emit({ type: 'say', sound: actionId === 'weiter' ? 'pass' : 'bid', seat, text: actionId === 'weiter' ? { de: 'Weiter', en: 'Pass' } : also ? { de: 'Ich spiele auch', en: 'I play too' } : { de: 'Ich spiele', en: 'I play' } });
        state.turn = (seat + 1) % 4;
        if (state.turn === state.first) resolveBids(state, ctx);
        return;
      }

      if (verb === 'stoss') { state.stoss = seat; ctx.emit({ type: 'say', sound: 'double', seat, text: { de: 'Stoß!', en: 'Double!' } }); return; }
      if (verb === 're') { state.re = true; ctx.emit({ type: 'say', sound: 'redouble', seat, text: { de: 'Re!', en: 'Redouble!' } }); return; }

      if (verb === 'karte') {
        const before = publicPartner(state);
        state.hands[seat] = state.hands[seat].filter((c) => c !== arg);
        state.trick.push({ seat, card: arg });
        state.log.push({ seat, card: arg });
        state.turn = (seat + 1) % 4;
        const now = publicPartner(state);
        if (before === null && now !== null) {
          ctx.emit({ type: 'bonus', sound: 'pair', seat: now, text: arg === calledAce(state) ? { de: 'Mitspieler!', en: 'Partner!' } : { de: 'Davongelaufen!', en: 'Ran away!' } });
        }
        return;
      }

      if (verb === 'einsammeln') {
        const { trick, game } = state;
        const winner = trickWinner(state, trick);
        const gain = sum(trick, (x) => eyes(x.card));
        state.eyes[winner] += gain;
        state.tricks[winner] += 1;
        state.winners.push(winner);
        state.trick = [];
        state.turn = winner;
        ctx.emit({ type: 'trick', seat: winner, value: gain });
        // Ein Tout ist mit dem ersten verlorenen Stich vorbei.
        if (state.winners.length === state.size || (game.tout && winner !== game.seat)) state.phase = 'end';
      }
    },

    /** Falsche Karte bei der Spielhilfe „Foul“. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'end'; } },

    result(state) {
      if (state.phase !== 'end') return null;
      const g = state.game;
      if (g.type === 'ramsch') return ramschResult(state);
      const mine = SEATS.map((s) => isDeclarer(state, s)); const foul = state.foul ?? null;   // Spielhilfe „Foul“: Die Partei des Fehlers verliert, ohne Schneider und Schwarz
      const own = sum(SEATS, (s) => (mine[s] ? state.eyes[s] : 0));
      const alone = g.type !== 'ruf';
      const { won, steps, value } = settle({
        type: g.type, tout: foul === null && g.tout, eyes: foul === null ? own : mine[foul] ? 59 : 62, tricks: foul !== null ? 1 : sum(SEATS, (s) => (mine[s] ? state.tricks[s] : 0)), size: state.size,
        runs: g.type === 'sie' ? 8 : runners(state).n, stoss: state.stoss !== null, re: state.re, legt: state.legt.filter(Boolean).length, muss: state.muss !== null && g.type === 'ruf',
      });
      const lines = steps.slice();
      if (alone) lines.push({ label: won ? { de: 'Drei Gegner zahlen', en: 'Three opponents pay' } : { de: 'An drei Gegner', en: 'To three opponents' }, value: '× 3' });
      const name = gameName(g);
      const end = won ? { de: 'gewonnen', en: 'won' } : { de: 'verloren', en: 'lost' };
      let title;
      if (g.type === 'sie') title = { de: `Sie! {s${g.seat}} hat alle Damen und Buben`, en: `Sie! {s${g.seat}} holds all queens and jacks` };
      else if (g.tout) title = won ? { de: `${name.de} gewonnen, alle Stiche`, en: `${name.en} won with every trick` } : { de: `${name.de} verloren im ${state.winners.length}. Stich`, en: `${name.en} lost in trick ${state.winners.length}` };
      else title = { de: `${name.de} ${end.de} mit ${own} zu ${120 - own}`, en: `${name.en} ${end.en}, ${own} to ${120 - own}` };
      const out = {
        points: SEATS.map((s) => (mine[s] === won ? 1 : -1) * value * (alone && s === g.seat ? 3 : 1)),
        winners: SEATS.filter((s) => mine[s] === won),
        title, lines, total: alone ? `${won ? '' : '−'}${3 * value}` : String(value),
      };
      const feats = won && alone && foul === null ? [g.type === 'solo' && 'solo', g.type === 'wenz' && 'wenz', state.tricks[g.seat] === state.size && 'schwarz'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      if (feats.length) out.feats = SEATS.map((s) => (s === g.seat ? feats : []));
      if (alone) out.totalSeat = g.seat;
      else out.notes = [{ de: `Spieler und Mitspieler: ${pair(state, true)}. Gegenspieler: ${pair(state, false)}.`, en: `Declarer and partner: ${pair(state, true)}. Opponents: ${pair(state, false)}.` }];
      return out;
    },

    view(state, seat) {
      const { phase, game, trick } = state;
      const active = this.turn(state);
      const me = seat >= 0 && (Array.isArray(active) ? active.includes(seat) : seat === active);
      const m = mode(state);
      const known = publicSides(state);
      const partner = game && game.type === 'ruf' && seat >= 0 && partnerOf(state) === seat;

      const zones = SEATS.map((s) => {
        const hand = state.hands[s];
        let cards;
        if (s === seat && phase === 'legen') {
          const half = state.size / 2;
          cards = sortHand(hand.slice(0, half), m).map((c) => show(c)).concat(kit.hide(half, `h${s}-`));
        } else cards = s === seat || (phase === 'sie' && s === game.seat) ? sortHand(hand, m).map((c) => show(c)) : kit.hide(hand.length, `h${s}-`);
        return { id: `hand${s}`, kind: 'hand', owner: s, cards };
      });
      zones.push({ id: 'stich', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });

      const seats = SEATS.map((s) => {
        const badges = [];
        if (phase === 'ansage' || phase === 'neu') {
          const first = SEATS.map((i) => (state.first + i) % 4).find((x) => state.bids[x] && state.bids[x] !== 'weiter');
          if (state.muss === s) badges.push({ text: { de: 'Muss spielen', en: 'Must play' }, tone: 'gold' });
          else if (state.bids[s]) badges.push(state.bids[s] === 'weiter' ? { text: { de: 'Weiter', en: 'Pass' }, tone: 'muted' } : { text: s === first ? { de: 'Spielt', en: 'Plays' } : { de: 'Spielt auch', en: 'Plays too' }, tone: 'gold' });
        } else if (game && game.type !== 'ramsch') {
          if (s === game.seat) badges.push({ text: { de: 'Spieler', en: 'Declarer' }, tone: 'gold' });
          else if (game.type === 'ruf') {
            if (known[s] === true) badges.push({ text: { de: 'Mitspieler', en: 'Partner' }, tone: 'gold' });
            else if (s === seat && partner) badges.push({ text: { de: 'Du bist Mitspieler', en: 'You are the partner' }, tone: 'gold' });
            else if (s === seat) badges.push({ text: { de: 'Du bist Gegenspieler', en: 'You are an opponent' }, tone: 'blue' });
            // Auf den schmalen Schildern der anderen steht nur, was mir hilft: Wer gehört zu mir?
            else if (known[s] === false && seat >= 0 && !partner && seat !== game.seat) badges.push({ text: { de: 'Partner', en: 'Partner' }, tone: 'blue' });
          }
          if (s === state.stoss) badges.push({ text: { de: 'Stoß', en: 'Double' }, tone: 'red' });
          if (s === game.seat && state.re) badges.push({ text: { de: 'Re', en: 'Redouble' }, tone: 'red' });
        }
        if (state.legt[s]) badges.push({ text: { de: 'Gelegt', en: 'Coin laid' }, tone: 'green' });
        return { cards: state.hands[s].length, tricks: state.tricks[s], points: state.eyes[s], badges };
      });

      const facts = [];
      if (game) {
        facts.push({ label: { de: 'Spiel', en: 'Game' }, value: gameName(game) });
        if (game.type === 'ruf') facts.push({ label: { de: 'Ruf-Ass', en: 'Called ace' }, value: SUIT_NAMES[game.suit], icon: game.suit });
        else if (game.type !== 'sie') facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, ...(m === 'J' ? { value: { de: 'nur Buben', en: 'jacks only' } } : m === 'Q' ? { value: { de: 'nur Damen', en: 'queens only' } } : { value: SUIT_NAMES[m], icon: m }) });
        if (game.seat !== null) facts.push({ label: { de: 'Spieler', en: 'Declarer' }, seat: game.seat });
      } else if (phase === 'ansage') facts.push({ label: { de: 'Trumpf im Rufspiel', en: 'Trumps in a Rufspiel' }, value: { de: 'Damen, Buben, Herz', en: 'queens, jacks, hearts' } });

      /* Was das Spiel nach heutigem Stand mindestens wert ist */
      const laid = state.legt.filter(Boolean).length;
      let score = null;
      if (game) {
        const left = game.type === 'ramsch' ? 1 : BASE[game.type] * (game.tout ? 2 : 1);
        const right = (state.stoss !== null ? 2 : 1) * (state.re ? 2 : 1) * 2 ** laid;
        score = {
          left, right, op: '×', total: left * right,
          leftLabel: game.tout ? { de: 'Tarif Tout', en: 'Tout rate' } : { de: 'Grundtarif', en: 'Base rate' },
          rightLabel: right > 1 ? { de: 'Verdoppelt', en: 'Doubled' } : { de: 'Faktor', en: 'Factor' },
        };
      }

      /* Augen der Parteien erst, wenn alle Parteien offen liegen */
      let meters = [];
      if (game && game.type === 'ramsch') meters = SEATS.map((s) => ({ label: { de: 'Augen', en: 'Points' }, seat: s, value: state.eyes[s], max: 120 }));
      else if (game && game.type !== 'sie' && !game.tout && known.every((x) => x !== null)) {
        const need = state.muss !== null && game.type === 'ruf' ? 60 : 61;
        meters = [true, false].map((side) => ({
          label: side ? (game.type === 'ruf' ? { de: 'Augen Spielerpartei', en: 'Declaring side' } : { de: 'Augen Spieler', en: 'Declarer' }) : { de: 'Augen Gegenspieler', en: 'Opponents' },
          value: sum(SEATS, (s) => (known[s] === side ? state.eyes[s] : 0)), max: 120, goal: side ? need : 121 - need,
          mine: seat >= 0 && known[seat] === side,
        }));
      }

      const n = state.winners.length;
      return {
        phase, prompt: makePrompt(state, seat, active), tip: me ? tip(state, seat) : null, seats, zones, facts, score, meters,
        lastTrick: n ? { winner: state.winners[n - 1], cards: state.log.slice((n - 1) * 4, n * 4).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    /**
     * Verteilt alles, was seat nicht sehen kann, neu. Berücksichtigt nicht bediente Farben,
     * die Regeln ums Ruf-Ass, Stoß und das Muss-Spiel.
     */
    determinize(state, seat, rng) {
      const s = copy(state);
      if (s.phase === 'end' || s.phase === 'sie') return s;
      const others = SEATS.filter((x) => x !== seat);
      const mine = s.phase === 'legen' ? s.size / 2 : s.size;
      if (s.turn !== seat) { s.choosing = s.muss !== null && s.phase === 'ansage'; s.tout = false; }

      // Beim Legen kennt man die eigene zweite Hälfte noch nicht.
      const pool = s.hands[seat].slice(mine);
      const room = {};
      for (const o of others) { pool.push(...s.hands[o]); room[o] = s.hands[o].length; }
      if (s.phase === 'legen') {
        const mixed = kit.shuffle(pool, rng);
        s.hands[seat] = s.hands[seat].slice(0, mine).concat(mixed.splice(0, s.size - mine));
        for (const o of others) s.hands[o] = mixed.splice(0, room[o]);
        return s;
      }

      const g = s.game;
      const m = mode(s);
      const gone = g ? voids(s) : [{}, {}, {}, {}];
      const ace = calledAce(s);
      const aceOut = ace && pool.includes(ace);
      /** Wie viele Karten der Ruffarbe hat ein Sitz schon ausgespielt, und hat er sie selbst klein angespielt? */
      let holder = null;
      const barred = {};
      let ranFrom = null;
      if (aceOut) {
        barred[g.seat] = true;
        if (s.stoss !== null) barred[s.stoss] = true;
        holder = publicPartner(s);
        if (holder === null) {
          if (s.trick.length && group(s.trick[0].card, m) === g.suit) {
            // Die Ruffarbe liegt: Wer schon zugegeben hat, hat das Ass nicht. Der Ausspieler nur, wenn er davonläuft.
            s.trick.slice(1).forEach((x) => { barred[x.seat] = true; });
            ranFrom = s.trick[0].seat;
          }
        }
      }
      // Der Spieler hatte eine Karte der Ruffarbe. Hat er sie noch nicht gezeigt, ist sie noch auf der Hand.
      const owes = ace && g.seat !== seat && !s.log.some((x) => x.seat === g.seat && group(x.card, m) === g.suit);
      const oldOne = s.muss !== null && s.muss !== seat ? 'CQ.0' : null;

      const allowed = (card, o) => {
        if (g && gone[o][group(card, m)]) return false;
        if (card === ace) return holder !== null ? o === holder : !barred[o];
        return card !== oldOne || o === s.muss;
      };
      const options = new Map(pool.map((c) => [c, others.filter((o) => allowed(c, o))]));
      const fits = (hands) => {
        if (owes && !hands[g.seat].some((c) => group(c, m) === g.suit)) return false;
        if (ranFrom !== null && ranFrom !== seat && hands[ranFrom].includes(ace) && hands[ranFrom].filter((c) => group(c, m) === g.suit).length < runNeeds(s) - 1) return false;
        return true;
      };

      const attempt = (fixed) => {
        const hands = {};
        for (const o of others) hands[o] = [];
        const held = new Set();
        for (const [c, o] of fixed) { hands[o].push(c); held.add(c); }
        const rest = kit.shuffle(pool.filter((c) => !held.has(c)), rng).sort((a, b) => options.get(a).length - options.get(b).length);
        // Karte unterbringen; ist alles voll, wird entlang einer Tauschkette Platz geschaffen.
        const place = (card, seen) => {
          const seatsFor = options.get(card);
          let free = 0;
          for (const o of seatsFor) free += room[o] - hands[o].length;
          if (free > 0) {
            let y = rng() * free;
            for (const o of seatsFor) { y -= room[o] - hands[o].length; if (y < 0) { hands[o].push(card); return true; } }
          }
          for (const o of seatsFor) {
            if (seen.includes(o)) continue;
            for (let k = 0; k < hands[o].length; k++) {
              const c = hands[o][k];
              if (held.has(c) || !options.get(c).some((q) => q !== o)) continue;
              hands[o].splice(k, 1);
              hands[o].push(card);
              if (place(c, seen.concat(o))) return true;
              hands[o].splice(hands[o].indexOf(card), 1);
              hands[o].splice(k, 0, c);
            }
          }
          return false;
        };
        return rest.every((c) => place(c, [])) && fits(hands) ? hands : null;
      };

      let found = null;
      for (let i = 0; i < 12 && !found; i++) found = attempt([]);
      if (!found && owes) {
        // Selten: Die Ruffarbe ist fast ausgespielt. Dann bekommt der Spieler gezielt eine Karte davon.
        for (const c of kit.shuffle(pool.filter((x) => group(x, m) === g.suit && x !== ace && options.get(x).includes(g.seat)), rng)) {
          for (let i = 0; i < 12 && !found; i++) found = attempt([[c, g.seat]]);
          if (found) break;
        }
      }
      if (!found && ranFrom !== null) { options.set(ace, options.get(ace).filter((o) => o !== ranFrom)); for (let i = 0; i < 40 && !found; i++) found = attempt([]); }
      if (!found) {
        // Kommt nicht vor, solange die Annahmen oben zur Wirklichkeit passen (siehe Tests).
        // Wenn doch, dann lieber eine unpassende Verteilung als die echte.
        s.loose = true;
        const mixed = kit.shuffle(pool, rng);
        found = {};
        for (const o of others) found[o] = mixed.splice(0, room[o]);
      }
      for (const o of others) s.hands[o] = found[o];

      // Geheime Ansagen neu auswürfeln: Der Erste hat meist ein Rufspiel, jeder Weitere etwas Höheres.
      if (s.phase === 'ansage' && s.muss === null) {
        let n = 0;
        for (let i = 0; i < 4; i++) {
          const o = (s.first + i) % 4;
          if (!s.bids[o] || s.bids[o] === 'weiter') continue;
          n++;
          if (o === seat) continue;
          const calls = callable(s.hands[o]);
          if (n === 1 && calls.length && rng() < 0.9) s.bids[o] = `ruf:${calls[Math.floor(rng() * calls.length)]}`;
          else s.bids[o] = n <= 2 && rng() < 0.5 ? 'wenz' : `solo:${SOLO_SUITS[Math.floor(rng() * 4)]}${n > 3 ? '+' : ''}`;
        }
      }
      return s;
    },
  };
};
