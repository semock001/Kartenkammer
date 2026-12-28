/*
 * Schafkopf nach den Regeln des Bayerischen Schafkopf-Vereins (BSV),
 * dazu die verbreiteten Hausregeln als Optionen.
 *
 * Ablauf: [blind] → [legen] → ansage → play → end
 *   Sonderwege: neu (alle sagen weiter, neu geben), sie (alle acht Ober und Unter auf einer Hand),
 *   kreuz (zwei offene Asse bestimmen die Partner), hochzeit und tausch (Trumpf anbieten),
 *   schieben (zwei Karten weitergeben vor dem Ramsch), aufdecken und flip (nur zu zweit)
 *
 * Wer im Rufspiel Mitspieler ist, steht nirgends im Zustand. Es wird immer aus dem Ruf-Ass
 * (Hand und gespielte Karten) abgeleitet, damit nichts auseinanderlaufen kann.
 * In Hochzeit und Kreuzspiel kennt ihn der ganze Tisch, dort steht er in game.mate.
 *
 * Spiele heißen 'ruf:C', 'wenz', 'geier', 'solo:H', 'fwenz:S', 'fgeier:D', 'bettel', 'obettel'
 * (offener Bettel), dazu 'hochzeit', 'kreuz', 'ramsch' und 'sie'. Ein '+' am Ende heißt Tout.
 *
 * Zu viert acht Karten (kurz sechs), zu dritt acht aus 24, zu zweit sechzehn: Dann liegen sie in
 * state.tisch, je Platz eine offene Karte (o) auf einer verdeckten (u). state.hands enthält immer
 * alle Karten, die ein Sitz noch hat, zu zweit also auch die verdeckten.
 */
export default (kit) => {
  const { suit, rank, eyes, show, sum, SUIT_NAMES } = kit;

  const SEATS = { 2: [0, 1], 3: [0, 1, 2], 4: [0, 1, 2, 3] };
  /** Alle Sitze; turnOrder: der Reihe nach ab dem Ausspieler. */
  const seatsOf = (state) => SEATS[state.hands.length];
  const turnOrder = (state) => seatsOf(state).map((i) => (state.first + i) % state.hands.length);
  const next = (state, seat) => (seat + 1) % state.hands.length;
  const NUMBER = { 1: { de: 'ein', en: 'one' }, 2: { de: 'zwei', en: 'two' }, 3: { de: 'drei', en: 'three' } };
  const SUIT_POWER = { C: 3, S: 2, H: 1, D: 0 };
  const PLAIN_POWER = { 7: 0, 8: 1, 9: 2, J: 3, Q: 4, K: 5, T: 6, A: 7 };
  const CALLABLE = ['C', 'S', 'D'];
  const SOLO_SUITS = ['C', 'S', 'H', 'D'];
  /** Rangfolge der Spiele (BSV 2.4.4), dazwischen die Hausregeln. ai.js benutzt dieselben Zahlen. */
  const HEIGHT = { ruf: 1, bettel: 1.5, fgeier: 1.7, geier: 2, fwenz: 2.5, wenz: 3, solo: 4, obettel: 4.5, 'fgeier+': 4.8, 'geier+': 5, 'fwenz+': 5.5, 'wenz+': 6, 'solo+': 7 };
  const TARIF = { turnier: { ruf: 1, solo: 5, extra: 1 }, wirtshaus: { ruf: 20, solo: 50, extra: 10 }, klein: { ruf: 10, solo: 20, extra: 5 } };
  const tarifOf = (state) => state.opt.tarif || TARIF.turnier;
  const TWO = (state) => state.hands.length === 2;
  /** Spielen zwei gegen zwei? */
  const PAIRS = ['ruf', 'hochzeit', 'kreuz'];
  const isBettel = (g) => !!g && (g.type === 'bettel' || g.type === 'obettel');
  /** Grundtarif. Der Bettel liegt in der Mitte zwischen Rufspiel und Einzelspiel. */
  const baseOf = (type, t = TARIF.turnier) => (PAIRS.includes(type) ? t.ruf : type === 'bettel' || type === 'obettel' ? Math.round((t.ruf + t.solo) / 2) : t.solo);

  const lower = (text) => text.toLowerCase();
  const aceName = (s) => ({ de: `${SUIT_NAMES[s].de}-Ass`, en: `ace of ${lower(SUIT_NAMES[s].en)}` });

  /* ---------------------------------------------------------------- */
  /* Spiele                                                            */
  /* ---------------------------------------------------------------- */
  function parse(id, seat, opt = {}) {
    const tout = id.endsWith('+');
    const [type, s] = (tout ? id.slice(0, -1) : id).split(':');
    // Ein Bettel mit Trumpf merkt sich Herz als Trumpffarbe, ohne Trumpf bleibt suit leer.
    return { type, suit: s || (opt.bettel === 'mit' && (type === 'bettel' || type === 'obettel') ? 'H' : null), tout, seat };
  }
  const height = (id) => { const g = parse(id); return HEIGHT[g.type + (g.tout ? '+' : '')]; };
  function gameName(g) {
    const tout = g.tout ? ' Tout' : '';
    const fixed = { ruf: 'Rufspiel', ramsch: 'Ramsch', sie: 'Sie', bettel: 'Bettel' }[g.type];
    if (fixed) return { de: fixed, en: fixed };
    if (g.type === 'obettel') return { de: 'Offener Bettel', en: 'Open Bettel' };
    if (g.type === 'hochzeit') return { de: 'Hochzeit', en: 'Marriage' };
    if (g.type === 'kreuz') return { de: 'Kreuzspiel', en: 'Cross game' };
    if (g.type === 'solo') return { de: `${SUIT_NAMES[g.suit].de}-Solo${tout}`, en: `${SUIT_NAMES[g.suit].en} solo${tout}` };
    const name = g.type === 'wenz' || g.type === 'fwenz' ? 'Wenz' : 'Geier';
    return g.suit ? { de: `${SUIT_NAMES[g.suit].de}-${name}${tout}`, en: `${SUIT_NAMES[g.suit].en} ${name}${tout}` } : { de: name + tout, en: name + tout };
  }

  /* ---------------------------------------------------------------- */
  /* Karten: Trumpf, Stärke, Bedienen                                  */
  /* ---------------------------------------------------------------- */
  /** Trumpfart: 'J' im Wenz, 'Q' im Geier, dahinter die Farbe im Farbwenz ('JC') und Farbgeier ('QC'), 'N' ohne Trumpf, sonst die Trumpffarbe unter Obern und Untern. */
  function mode(state) {
    const g = state.game;
    if (!g) return 'H';
    if (isBettel(g)) return g.suit || 'N';
    if (g.type === 'wenz' || g.type === 'fwenz') return `J${g.suit || ''}`;
    if (g.type === 'geier' || g.type === 'fgeier') return `Q${g.suit || ''}`;
    return g.type === 'solo' ? g.suit : 'H';
  }
  /** Trumpfstärke, -1 = kein Trumpf. */
  function trumpPower(card, m) {
    const s = card[0];
    const r = card[1];
    if (m === 'N') return -1;
    if (m[0] === 'J' || m[0] === 'Q') return r === m[0] ? 20 + SUIT_POWER[s] : s === m[1] ? PLAIN_POWER[r] : -1;
    if (r === 'Q') return 20 + SUIT_POWER[s];
    if (r === 'J') return 10 + SUIT_POWER[s];
    return s === m ? PLAIN_POWER[r] : -1;
  }
  /** Farbgruppe zum Bedienen: 'T' oder die Farbe. */
  const group = (card, m) => (trumpPower(card, m) >= 0 ? 'T' : suit(card));
  /** Alle Trümpfe des Spiels von oben nach unten. */
  const trumpList = (state) => {
    const m = mode(state);
    return deckOf(state).filter((c) => trumpPower(c, m) >= 0).sort((a, b) => trumpPower(b, m) - trumpPower(a, m));
  };
  /** Ohne Siebener und Achter: kurze Karte, und immer zu dritt. */
  const deckOf = (state) => kit.buildDeck({ suits: kit.SUITS, ranks: state.size === 6 || state.hands.length === 3 ? ['9', 'T', 'J', 'Q', 'K', 'A'] : ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] });

  function trickWinner(state, trick) {
    const m = mode(state);
    const strength = (card, lead) => {
      const t = trumpPower(card, m);
      if (t >= 0) return 50 + t;
      return trumpPower(lead, m) < 0 && suit(card) === suit(lead) ? PLAIN_POWER[rank(card)] : -1;
    };
    return trick[kit.trickWinner(trick.map((x) => x.card), strength)].seat;
  }
  /** Karten, aus denen ein Sitz gerade wählen kann: die Hand, zu zweit die offenen Karten auf dem Tisch. */
  const handOf = (state, seat) => (state.tisch ? state.tisch[seat].filter((x) => x.o && x.auf).map((x) => x.o) : state.hands[seat]);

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
  /** Zum Davonlaufen braucht man das Ass und drei weitere Karten der Ruffarbe, mit kurzer Karte zwei. 99: verboten. */
  const runNeeds = (state) => (state.opt.davonlaufen === false ? 99 : state.size === 6 ? 3 : 4);
  /** Sitz mit dem Ruf-Ass (Hand oder gespielt), null außerhalb des Rufspiels. */
  function partnerOf(state) {
    const ace = calledAce(state);
    if (!ace) return null;
    const x = state.log.find((e) => e.card === ace);
    return x ? x.seat : seatsOf(state).find((s) => state.hands[s].includes(ace));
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
    const hand = handOf(state, seat);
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

  /** Farben, die ein Sitz nachweislich nicht mehr hat (nicht bedient). Nach dem Tausch hat der Anbieter einer Hochzeit keinen Trumpf mehr. */
  function voids(state) {
    const m = mode(state);
    const n = state.hands.length;
    const out = seatsOf(state).map(() => ({}));
    let lead = null;
    state.log.forEach((x, i) => {
      const g = group(x.card, m);
      if (i % n === 0) lead = g;
      else if (g !== lead) out[x.seat][lead] = true;
    });
    if (state.game && state.game.type === 'hochzeit') out[state.game.mate].T = true;
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Parteien                                                          */
  /* ---------------------------------------------------------------- */
  /** Gehört der Sitz zur Spielerpartei? (Wahrheit, nur für eigene Karten und die Abrechnung) */
  const isDeclarer = (state, seat) => seat === state.game.seat || (PAIRS.includes(state.game.type) && seat === (state.game.mate ?? partnerOf(state)));
  /** Was der ganze Tisch weiß: true Spielerpartei, false Gegenspieler, null offen. */
  function publicSides(state) {
    const g = state.game;
    const seats = seatsOf(state);
    if (!g || g.type === 'ramsch') return seats.map(() => null);
    if (g.type !== 'ruf') return seats.map((s) => isDeclarer(state, s));
    const p = state.phase === 'end' ? partnerOf(state) : publicPartner(state);
    if (p !== null) return seats.map((s) => s === g.seat || s === p);
    return seats.map((s) => (s === g.seat ? true : s === state.stoss ? false : null));
  }
  const pair = (state, side) => seatsOf(state).filter((s) => isDeclarer(state, s) === side).sort((a, b) => (b === state.game.seat) - (a === state.game.seat)).map((s) => `{s${s}}`).join(', ');

  /* ---------------------------------------------------------------- */
  /* Stoß, Re und weiter bis zum Hirsch                                */
  /* ---------------------------------------------------------------- */
  const CALLS = [
    { id: 'stoss', label: { de: 'Stoß geben (doppelt)', en: 'Double (Stoß)' }, say: { de: 'Stoß!', en: 'Double!' }, badge: { de: 'Stoß', en: 'Double' } },
    { id: 're', label: { de: 'Re geben (noch mal doppelt)', en: 'Redouble (Re)' }, say: { de: 'Re!', en: 'Redouble!' }, badge: { de: 'Re', en: 'Redouble' } },
    { id: 'sub', label: { de: 'Sub sagen (achtfach)', en: 'Say Sub (eight times)' }, say: { de: 'Sub!', en: 'Sub!' }, badge: { de: 'Sub', en: 'Sub' } },
    { id: 'hirsch', label: { de: 'Hirsch sagen (16-fach)', en: 'Say Hirsch (16 times)' }, say: { de: 'Hirsch!', en: 'Hirsch!' }, badge: { de: 'Hirsch', en: 'Hirsch' } },
  ];
  /** Wie oft wurde schon verdoppelt? 1 Stoß, 2 Re, 3 Sub, 4 Hirsch */
  const doubled = (state) => (state.stoss === null ? 0 : 1 + !!state.re + !!state.sub + !!state.hirsch);
  /**
   * Gegenspieler dürfen Stoß geben, solange sie noch keine Karte gespielt haben. Danach darf der Spieler bis zu
   * seiner zweiten Karte Re sagen, und so geht es hin und her, jedes Mal mit einer Karte mehr Zeit.
   */
  function doubling(state, seat) {
    if (state.phase !== 'play' || state.trick.length === state.hands.length || !state.opt.stoss || state.muss !== null) return [];
    const g = state.game;
    if (g.type === 'ramsch') return [];
    const n = doubled(state);
    const had = state.size - state.hands[seat].length;
    if (n >= ({ sub: 3, hirsch: 4 }[state.opt.stossbis] || 2) || had > n) return [];
    if (n === 0 ? isDeclarer(state, seat) : seat !== (n % 2 ? g.seat : state.stoss)) return [];
    return [{ id: CALLS[n].id, label: CALLS[n].label, tone: 'red', quiet: true }];
  }
  /** Der Spielerpartei genügen 60 Augen im Muss-Rufspiel, und wenn die Gegner mit Stoß das Spiel übernommen haben. */
  const sixty = (state) => (state.muss !== null && state.game.type === 'ruf') || (!!state.opt.uebernahme && doubled(state) % 2 === 1);

  /* ---------------------------------------------------------------- */
  /* Abrechnung                                                        */
  /* ---------------------------------------------------------------- */
  /** Laufende: ununterbrochene Reihe der höchsten Trümpfe bei einer Partei. */
  function runners(state) {
    const g = state.game;
    if (state.opt.laufende === false || isBettel(g)) return { n: 0, side: true };
    const owner = {};
    seatsOf(state).forEach((s) => state.hands[s].forEach((c) => { owner[c] = s; }));
    for (const x of state.log) owner[x.card] = x.seat;
    const list = trumpList(state);
    const side = isDeclarer(state, owner[list[0]]);
    const max = PAIRS.includes(g.type) ? list.length : Math.min(state.size, list.length);
    let n = 0;
    while (n < max && isDeclarer(state, owner[list[n]]) === side) n++;
    return n >= (['wenz', 'geier', 'fwenz', 'fgeier'].includes(g.type) ? 2 : 3) ? { n, side } : { n: 0, side };
  }

  /** Münzen: 'blind' zählt vierfach, eine gewöhnliche doppelt. */
  const coins = (state) => ({ legt: state.legt.filter((x) => x && x !== 'blind').length, blind: state.legt.filter((x) => x === 'blind').length });
  /** Verdopplungen, die für das ganze Spiel gelten, egal wer gewinnt. add: times aus settle() */
  function stakes(r, times) {
    if (r.legt) times(2 ** r.legt, r.legt === 1 ? 'Einmal gelegt' : `${r.legt} mal gelegt`, r.legt === 1 ? 'One coin laid' : `${r.legt} coins laid`);
    if (r.blind) times(4 ** r.blind, r.blind === 1 ? 'Einmal blind gelegt' : `${r.blind} mal blind gelegt`, r.blind === 1 ? 'One coin laid blind' : `${r.blind} coins laid blind`);
    if (r.bock) times(2, 'Bockrunde', 'Bock round');
  }

  /**
   * Abrechnung nach dem Tarif des BSV (4.2.3), eine Zähleinheit = ein Punkt.
   * r: { type, tout, eyes, tricks (der Spielerpartei), size, runs, stoss, re, sub, hirsch, legt, blind, bock,
   *      muss (60 Augen genügen), tarif }
   * Ergebnis: won, steps (Rechenweg), value (Punkte je Gegenüber).
   */
  function settle(r) {
    const steps = [];
    const t = r.tarif || TARIF.turnier;
    let value = 0;
    const add = (n, de, en) => { value += n; steps.push({ label: { de, en }, value: steps.length ? `+${n}` : `${n}` }); };
    const times = (n, de, en) => { value *= n; steps.push({ label: { de, en }, value: `× ${n}` }); };
    const all = r.tricks === r.size;
    const bettel = isBettel(r);
    const won = r.type === 'sie' || (bettel ? r.tricks === 0 : r.tout ? all : r.eyes >= (r.muss ? 60 : 61));
    const base = { ruf: ['Rufspiel', 'Rufspiel'], hochzeit: ['Hochzeit', 'marriage'], kreuz: ['Kreuzspiel', 'cross game'], bettel: ['Bettel', 'Bettel'], obettel: ['Bettel', 'Bettel'] }[r.type] || ['Einzelspiel', 'solo game'];
    add(baseOf(r.type, t), `Grundtarif ${base[0]}`, `Base rate ${base[1]}`);
    if (r.type !== 'sie' && !r.tout && !bettel) {
      const least = r.muss ? 30 : 31; // so viele Augen braucht die Spielerpartei, um aus dem Schneider zu sein
      if (r.eyes < least || 120 - r.eyes < 61 - least) add(t.extra, 'Schneider', 'Schneider');
      if (all || r.tricks === 0) add(t.extra, 'Schwarz', 'Schwarz');
    }
    if (r.runs) add(r.runs * t.extra, `${r.runs} Laufende`, `${r.runs} runners`);
    if (r.type === 'obettel') times(2, 'Offen gespielt', 'Played open');
    if (r.type === 'sie') times(4, 'Sie', 'Sie');
    if (r.tout) times(2, 'Tout', 'Tout');
    if (r.stoss) times(2, 'Stoß', 'Double (Stoß)');
    if (r.re) times(2, 'Re', 'Redouble (Re)');
    if (r.sub) times(2, 'Sub', 'Sub');
    if (r.hirsch) times(2, 'Hirsch', 'Hirsch');
    stakes(r, times);
    return { won, steps, value };
  }

  /** Ramsch: Wer verliert? Augen, dann Stiche, dann Trümpfe im Stichhaufen, dann der höchste davon. */
  function ramschLoser(state) {
    const m = mode(state);
    const seats = seatsOf(state);
    const pile = seats.map(() => []);
    state.log.forEach((x, i) => pile[state.winners[Math.floor(i / seats.length)]].push(x.card));
    const marks = seats.map((s) => {
      const t = pile[s].map((c) => trumpPower(c, m)).filter((p) => p >= 0);
      return [state.eyes[s], state.tricks[s], t.length, Math.max(-1, ...t)];
    });
    return turnOrder(state).reduce((a, b) => { const k = [0, 1, 2, 3].find((i) => marks[a][i] !== marks[b][i]); return k !== undefined && marks[b][k] > marks[a][k] ? b : a; });
  }
  function ramschResult(state) {
    const lines = [];
    const seats = seatsOf(state);
    const t = tarifOf(state);
    const foes = seats.length - 1;
    const sweep = state.foul != null ? undefined : seats.find((s) => state.tricks[s] === state.size);
    let factor = 1;
    const twice = () => stakes({ ...coins(state), bock: state.bock > 0 }, (n, de, en) => { factor *= n; lines.push({ label: { de, en }, value: `× ${n}` }); });
    if (sweep !== undefined) {
      const seven = t.solo + 2 * t.extra;
      lines.push({ label: { de: 'Durchmarsch, wie ein Solo mit Schwarz', en: 'Took every trick, like a solo with Schwarz' }, value: String(seven) });
      twice();
      return {
        points: seats.map((s) => (s === sweep ? foes : -1) * seven * factor), winners: [sweep], totalSeat: sweep, total: String(foes * seven * factor),
        title: { de: `Durchmarsch von {s${sweep}}`, en: `{s${sweep}} took every trick` },
        lines: lines.concat({ label: { de: `${foes === 3 ? 'Drei' : 'Zwei'} Gegner zahlen`, en: `${foes === 3 ? 'Three' : 'Two'} opponents pay` }, value: `× ${foes}` }),
      };
    }
    const loser = state.foul ?? ramschLoser(state);
    const maids = state.opt.jungfrau === false || state.foul != null ? 0 : seats.filter((s) => state.tricks[s] === 0).length;
    lines.push({ label: { de: 'Grundtarif', en: 'Base rate' }, value: String(t.ruf) });
    if (maids) lines.push({ label: maids === 1 ? { de: 'Eine Jungfrau (kein Stich)', en: 'One player without a trick' } : { de: 'Zwei Jungfrauen (kein Stich)', en: 'Two players without a trick' }, value: `× ${2 ** maids}` });
    twice();
    const value = t.ruf * 2 ** maids * factor;
    lines.push({ label: { de: `An ${NUMBER[foes].de} Gegner`, en: `To ${NUMBER[foes].en} opponents` }, value: `× ${foes}` });
    return {
      points: seats.map((s) => (s === loser ? -foes : 1) * value), winners: seats.filter((s) => s !== loser), totalSeat: loser, total: `−${foes * value}`,
      title: { de: `Ramsch: Die meisten Augen (${state.eyes[loser]}) hat {s${loser}}`, en: `Ramsch: most points (${state.eyes[loser]}) for {s${loser}}` }, lines,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Stock, Bock und Kreuzrunde: was über das Spiel hinausgeht          */
  /* ---------------------------------------------------------------- */
  /** Für so viele Spiele gilt ein neuer Bock. */
  const around = (state) => (state.opt.bockdauer === 'spiel' ? 1 : state.hands.length);
  /** Löst dieses Spiel einen Bock aus? Zu zweit ist jedes Spiel ein Einzelspiel, dort zählt nur 60 zu 60. */
  function bockCause(state, won, own) {
    const { opt, game: g } = state;
    if (!opt.bock || state.foul != null || g.type === 'ramsch' || g.type === 'sie') return false;
    if (opt.bock60 && own === 60 && !g.tout && !isBettel(g)) return true;
    if (TWO(state) || PAIRS.includes(g.type)) return false;
    return (!won && (opt.bocksolo === 'alle' || (opt.bocksolo === 'tout' && g.tout))) || (!!opt.bockherz && g.type === 'solo' && g.suit === 'H');
  }
  /** Ergänzt das Ergebnis um Stock und um alles, was ins nächste Spiel mitgeht. won, own: nur mit einem Spieler */
  function settleTable(state, out, won = false, own = 0) {
    const { opt, game: g } = state;
    const n = state.hands.length;
    if (!opt.stock && !opt.bock && opt.kreuz !== 'verloren') return out;
    const notes = out.notes || [];
    const carry = {};
    if (opt.stock) {
      const paid = state.gezahlt || 0;
      let stock = state.stock || 0;
      out.points = out.points.map((p) => p - paid);
      if (paid) notes.push({ de: `In den Stock hat jeder ${paid} gezahlt.`, en: `Everyone paid ${paid} into the pot.` });
      // Zu viert geht es um ihn nur im Rufspiel, zu dritt in jedem Spiel.
      if (stock && g.seat !== null && (g.type === 'ruf' || n === 3)) {
        out.points[g.seat] += won ? stock : -stock;
        notes.push(won ? { de: `{s${g.seat}} bekommt den Stock: ${stock}.`, en: `{s${g.seat}} wins the pot: ${stock}.` } : { de: `{s${g.seat}} verdoppelt den Stock und zahlt ${stock}.`, en: `{s${g.seat}} doubles the pot and pays ${stock}.` });
        stock = won ? 0 : 2 * stock;
      }
      if (stock && state.letzte) {
        out.points = out.points.map((p) => p + stock / n);
        notes.push({ de: `Das war das letzte Spiel. Der Stock wird geteilt, jeder bekommt ${stock / n}.`, en: `That was the last deal. The pot is shared, ${stock / n} for everyone.` });
        stock = 0;
      }
      if (stock) carry.stock = stock;
    }
    if (opt.bock) {
      const cause = bockCause(state, won, own);
      const left = Math.max(0, (state.bock || 0) - 1) + (cause ? around(state) : 0);
      if (cause) notes.push(opt.bockdauer === 'spiel' ? { de: 'Das nächste Spiel zählt doppelt.', en: 'The next deal counts double.' } : { de: `Bockrunde: Die nächsten ${left} Spiele zählen doppelt.`, en: `Bock round: the next ${left} deals count double.` });
      if (left) carry.bock = left;
    }
    if (opt.kreuz === 'verloren' && n === 4) {
      const cause = !PAIRS.includes(g.type) && g.type !== 'ramsch' && g.type !== 'sie' && !won;
      const left = Math.max(0, (state.kreuz || 0) - 1) + (cause ? 4 : 0);
      if (cause) notes.push({ de: `Kreuzrunde: In den nächsten ${left} Spielen bestimmen zwei offene Asse die Partner.`, en: `Cross round: in the next ${left} deals two face-up aces decide the partners.` });
      if (left) carry.kreuz = left;
    }
    if (notes.length) out.notes = notes;
    out.carry = Object.keys(carry).length ? carry : null;
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Geben und Ansagen                                                 */
  /* ---------------------------------------------------------------- */
  function deal(state, ctx) {
    const cards = kit.shuffle(deckOf(state), ctx.rng);
    const seats = seatsOf(state);
    state.hands = seats.map((s) => cards.slice(s * state.size, (s + 1) * state.size));
    state.bids = seats.map(() => null);
    state.legt = seats.map(() => null);
    state.choosing = false;
    state.tout = false;
    state.turn = state.first;
    ctx.emit({ type: 'deal' });
    if (TWO(state)) {
      // Oben liegt die erste Hälfte, darunter die zweite. Zuerst sieht nur, wer ansagt, vier seiner Karten.
      state.tisch = state.hands.map((h, s) => h.slice(0, 8).map((o, i) => ({ o, u: h[8 + i], auf: s === state.first && i < 4 })));
      state.phase = 'ansage';
      state.choosing = true;
    } else if (state.opt.legen) state.phase = state.opt.blind ? 'blind' : 'legen'; else openBidding(state, ctx);
  }
  /** Nach dem Aufnehmen: Alle acht Ober und Unter auf einer Hand sind ein Sie, das gewinnt sofort. */
  function openBidding(state, ctx) {
    const seat = state.size === 8 ? seatsOf(state).find((s) => state.hands[s].every((c) => rank(c) === 'Q' || rank(c) === 'J')) : undefined;
    if (seat === undefined) {
      state.phase = 'ansage';
      if (isCross(state)) { state.phase = 'kreuz'; state.asse = openAces(state); }
      return;
    }
    state.phase = 'sie';
    state.game = { type: 'sie', suit: null, tout: false, seat };
    ctx.emit({ type: 'say', sound: 'done', seat, text: { de: 'Sie!', en: 'Sie!' } });
  }

  /** Kreuzrunde: nur zu viert. */
  const isCross = (state) => state.hands.length === 4 && (state.opt.kreuz === 'immer' || (state.opt.kreuz === 'erste' && !!state.erste) || (state.opt.kreuz === 'verloren' && state.kreuz > 0));
  /** Die ersten beiden Asse, die beim Geben an verschiedene Plätze gehen. Hat einer alle vier, gehört der Platz gegenüber zu ihm. */
  function openAces(state) {
    const found = [];
    for (let i = 0; i < state.size; i++) for (const s of turnOrder(state)) {
      const card = state.hands[s][i];
      if (rank(card) === 'A' && !found.some((x) => x.seat === s)) found.push({ seat: s, card });
    }
    return found.length > 1 ? found.slice(0, 2) : [found[0], { seat: (found[0].seat + 2) % 4, card: null }];
  }

  /** Was darf man an diesem Tisch allein spielen? Zu zweit sieht man zu wenig für einen Bettel oder Tout. */
  function aloneTypes(state) {
    const { opt } = state;
    const bettel = !TWO(state) && (opt.bettel === 'ohne' || opt.bettel === 'mit');
    return ['wenz', 'solo', opt.geier && 'geier', opt.farbwenz && 'fwenz', opt.farbgeier && 'fgeier', bettel && 'bettel', bettel && opt.bettelopen && 'obettel'].filter(Boolean);
  }
  /** Welche Rangstufen gibt es an diesem Tisch? */
  function ladder(state) {
    const types = aloneTypes(state);
    return [...(state.hands.length === 4 ? ['ruf'] : []), ...types, ...types.filter((t) => !t.endsWith('bettel')).map((t) => `${t}+`)].map((k) => HEIGHT[k]).sort((a, b) => a - b);
  }
  /** Sitze, die schon „Ich spiele“ gesagt haben. */
  const spoken = (state) => turnOrder(state).filter((s) => state.bids[s] && state.bids[s] !== 'weiter' && state.bids[s] !== 'hochzeit');
  /** So hoch muss ein Spiel mindestens sein. Jedes „Ich spiele auch“ verspricht eine Stufe mehr als das davor. */
  function least(state) {
    const steps = ladder(state);
    return steps[Math.min(spoken(state).length, steps.length - 1)];
  }
  /** Spiele, die ein Sitz jetzt nennen darf, ohne Rücksicht auf den Tout-Schalter. */
  function choices(state, seat) {
    const calls = state.hands.length === 4 ? callable(state.hands[seat]).map((s) => `ruf:${s}`) : [];
    const types = aloneTypes(state);
    const colors = (t) => SOLO_SUITS.map((s) => `${t}:${s}`);
    const alone = ['bettel', 'obettel', 'fgeier', 'geier', 'fwenz', 'wenz', 'solo'].filter((t) => types.includes(t)).flatMap((t) => (['fgeier', 'fwenz', 'solo'].includes(t) ? colors(t) : [t]));
    if (TWO(state)) return alone;
    if (state.muss !== null) return calls.length ? calls : alone;
    const min = least(state);
    return [...calls, ...alone, ...alone.filter((g) => !g.endsWith('bettel')).map((g) => `${g}+`)].filter((g) => height(g) >= min);
  }
  /** Hochzeit anbieten darf, wer genau einen Trumpf hat. Sie geht einem Rufspiel vor, ein Einzelspiel geht ihr vor. */
  const canMarry = (state, seat) => !!state.opt.hochzeit && state.hands.length === 4 && state.muss === null && state.hands[seat].filter((c) => trumpPower(c, 'H') >= 0).length === 1;

  /** Alle haben sich gemeldet: Das höchste Spiel gilt, bei Gleichstand der frühere Sitz. */
  function resolveBids(state, ctx) {
    const bidders = spoken(state);
    const offers = state.ehe ? [] : turnOrder(state).filter((s) => state.bids[s] === 'hochzeit');
    if (offers.length && bidders.every((s) => state.bids[s].startsWith('ruf'))) { offer(state, offers, ctx); return; }
    if (!bidders.length) { allPassed(state, ctx); return; }
    const seat = bidders.reduce((a, b) => (height(state.bids[b]) > height(state.bids[a]) ? b : a));
    begin(state, parse(state.bids[seat], seat, state.opt), ctx);
    forget(state, seat);
  }
  /** Übertrumpfte Ansagen bleiben geheim: Der Inhalt wird vergessen. */
  function forget(state, seat) { state.bids = state.bids.map((b, s) => (b === 'weiter' || b === 'hochzeit' || s === seat ? b : 'spielt')); }
  /** Der Erste aus der Liste bietet seinen Trumpf reihum an. Will ihn niemand, geht es ohne Hochzeit weiter. */
  function offer(state, list, ctx) {
    if (!list.length) { resolveBids(state, ctx); state.ehe = null; return; }
    const [von, ...rest] = list;
    state.phase = 'hochzeit';
    state.ehe = { von, an: null, trumpf: state.hands[von].find((c) => trumpPower(c, 'H') >= 0), zurueck: null, rest };
    state.turn = next(state, von);
  }
  function allPassed(state, ctx) {
    if (state.opt.weiter === 'ramsch') {
      if (!state.opt.schieben) { begin(state, { type: 'ramsch', suit: null, tout: false, seat: null }, ctx); return; }
      state.phase = 'schieben';
      state.wahl = seatsOf(state).map(() => []);
      state.fertig = seatsOf(state).map(() => false);
    } else if (state.opt.weiter === 'muss') {
      state.phase = 'ansage';
      state.muss = seatsOf(state).find((s) => state.hands[s].includes('CQ.0'));
      state.turn = state.muss;
      state.choosing = true;
      state.bids[state.muss] = null;
      ctx.emit({ type: 'say', sound: 'announce', seat: state.muss, text: { de: 'Dann muss ich!', en: 'Then I must!' } });
    } else state.phase = 'neu';
  }
  function begin(state, game, ctx) {
    state.game = game;
    state.phase = TWO(state) ? 'aufdecken' : 'play';
    state.choosing = false;
    state.farbe = null;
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
    ...(state.tisch ? { tisch: state.tisch.map((l) => l.map((x) => ({ ...x }))) } : {}), ...(state.ehe ? { ehe: { ...state.ehe } } : {}),
    ...(state.wahl ? { wahl: state.wahl.map((l) => l.slice()), fertig: state.fertig.slice() } : {}), ...(state.geschoben ? { geschoben: state.geschoben.slice() } : {}),
  });

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  function ranking(m) {
    const extra = m[1] ? { de: `, dann ${SUIT_NAMES[m[1]].de}`, en: `, then ${lower(SUIT_NAMES[m[1]].en)}` } : null;
    if (m[0] === 'J') return extra ? { de: `erst die vier Buben${extra.de}`, en: `first the four jacks${extra.en}` } : { de: 'nur die vier Buben', en: 'only the four jacks' };
    if (m[0] === 'Q') return extra ? { de: `erst die vier Damen${extra.de}`, en: `first the four queens${extra.en}` } : { de: 'nur die vier Damen', en: 'only the four queens' };
    return { de: `erst die vier Damen, dann die vier Buben, dann ${SUIT_NAMES[m].de}`, en: `first the four queens, then the four jacks, then ${lower(SUIT_NAMES[m].en)}` };
  }

  /** Tipp bei der Auswahl eines Spiels. */
  function choosingTip(state, seat) {
    const hand = state.hands[seat];
    const four = state.hands.length === 4;
    if (state.tout) return { de: 'Tout heißt: Du willst jeden einzelnen Stich machen. Das zählt doppelt.', en: 'Tout means you intend to win every single trick. It counts double.' };
    if (state.farbe === 'fwenz') return { de: 'Im Farbwenz sind die vier Buben Trumpf und danach deine Farbe. Die Damen sind gewöhnliche Karten.', en: 'In a suit Wenz the four jacks are trumps, followed by your suit. Queens are ordinary cards.' };
    if (state.farbe === 'fgeier') return { de: 'Im Farbgeier sind die vier Damen Trumpf und danach deine Farbe. Die Buben sind gewöhnliche Karten.', en: 'In a suit Geier the four queens are trumps, followed by your suit. Jacks are ordinary cards.' };
    const first = !spoken(state).length;
    if (four && first && !callable(hand).length) {
      const none = CALLABLE.every((s) => hand.includes(`${s}A.0`)) ? { de: 'Du hast alle drei Asse selbst', en: 'You hold all three aces yourself' } : { de: 'Zu keinem fremden Ass hast du eine passende Karte', en: 'You have no matching card for any ace you could call' };
      return { de: `${none.de}, deshalb geht kein Rufspiel. Allein spielen kannst du aber.`, en: `${none.en}, so there is no Rufspiel. You can still play alone.` };
    }
    if (aloneTypes(state).includes('bettel') && !(four && first)) return { de: 'Beim Bettel darfst du keinen einzigen Stich machen. Alle anderen Spiele gewinnst du mit 61 Augen.', en: 'In a Bettel you must not win a single trick. All other games are won with 61 points.' };
    if (state.opt.geier && !(four && first)) return { de: 'Im Wenz sind nur die vier Buben Trumpf, im Geier nur die vier Damen. Im Solo kommt eine ganze Farbe dazu.', en: 'In a Wenz only the four jacks are trumps, in a Geier only the four queens. A solo adds a whole suit.' };
    return four && first ? { de: 'Beim Rufspiel wird der Besitzer des gerufenen Asses dein Mitspieler. Wenz und Solo spielst du allein gegen drei.', en: 'In a Rufspiel the holder of the called ace becomes your partner. Wenz and solo are you alone against three.' } : { de: 'Im Wenz sind nur die vier Buben Trumpf. Im Solo sind es Damen, Buben und eine Farbe deiner Wahl.', en: 'In a Wenz only the four jacks are trumps. In a solo it is queens, jacks and a suit of your choice.' };
  }

  /** Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt. */
  function tip(state, seat) {
    const { phase, game, trick } = state;
    const hand = handOf(state, seat);
    const m = mode(state);
    if (phase === 'blind') return { de: 'Blind heißt: Du hast noch keine Karte gesehen. Das ist reines Glück und gilt für alle am Tisch.', en: 'Blind means you have not seen a single card yet. It is pure luck and counts for the whole table.' };
    if (phase === 'legen') return { de: 'Lohnt sich mit drei oder vier Trümpfen. Es gilt für alle am Tisch, auch wenn du verlierst.', en: 'Worth it with three or four trumps. It counts for the whole table, even if you lose.' };
    if (phase === 'hochzeit') return { de: 'Nimmst du an, spielt ihr zusammen: Du bekommst einen Trumpf und gibst eine andere Karte zurück. Gut ab fünf eigenen Trümpfen.', en: 'If you accept, you play together: you get one trump and give another card back. Good if you hold five trumps or more.' };
    if (phase === 'tausch') return { de: 'Gut ist die einzige Karte einer Farbe. Dann kannst du diese Farbe später stechen.', en: 'A good choice is the only card of a suit. Then you can trump that suit later.' };
    if (phase === 'schieben') return { de: 'Im Ramsch verliert, wer die meisten Augen hat. Gib hohe Karten ab oder werde eine Farbe ganz los.', en: 'In Ramsch whoever has the most points loses. Pass high cards or get rid of a whole suit.' };
    if (phase === 'ansage') {
      if (state.tisch) return { de: 'Du siehst erst vier deiner sechzehn Karten. Nimm als Trumpf, wovon du viel und Hohes siehst. Du brauchst 61 Augen.', en: 'You only see four of your sixteen cards yet. Choose trumps you see many and high cards of. You need 61 points.' };
      if (state.muss !== null) return state.hands.length === 4 && callable(hand).length ? { de: 'Beim Muss-Spiel genügen dir und deinem Mitspieler schon 60 Augen.', en: 'In a forced game you and your partner need only 60 points.' } : { de: 'Du kannst kein Ass rufen. Deshalb musst du allein spielen.', en: 'There is no ace you can call, so you must play alone.' };
      if (state.choosing) return choosingTip(state, seat);
      const n = hand.filter((c) => trumpPower(c, 'H') >= 0).length;
      if (canMarry(state, seat)) return { de: 'Du hast nur einen Trumpf. Mit einer Hochzeit bietest du ihn an und findest so einen Partner. Nur ein Einzelspiel geht vor.', en: 'You hold just one trump. With a marriage you offer it and find a partner. Only a game played alone goes first.' };
      if (spoken(state).length) return { de: 'Schon jemand spielt. Du kommst nur mit einem höheren Spiel dran: Wenz, Solo oder Tout.', en: 'Someone is already playing. You need a higher game: Wenz, solo or Tout.' };
      if (state.hands.length === 3) return { de: 'Zu dritt spielt immer einer allein. Für ein Solo brauchst du etwa sechs Trümpfe mit hohen Damen, für einen Wenz zwei Buben und Asse.', en: 'With three players somebody always plays alone. A solo needs about six trumps with high queens, a Wenz two jacks and some aces.' };
      return { de: `Trumpf sind Damen, Buben und Herz. Du hast ${n}. Ab ${state.size === 6 ? 'vier' : 'fünf'} lohnt sich ein Rufspiel, am besten sind hohe Damen dabei.`, en: `Trumps are queens, jacks and hearts. You hold ${n}. With ${state.size === 6 ? 'four' : 'five'} or more a Rufspiel is worth a try, ideally with high queens.` };
    }
    if (phase !== 'play') return null;
    const { suit: called } = game;
    const ace = calledAce(state);
    const mine = game.type !== 'ramsch' && isDeclarer(state, seat);
    if (game.type === 'ramsch') return trick.length ? { de: 'Wirf hohe Karten in Stiche, die ein anderer bekommt. Wer die meisten Augen hat, verliert.', en: 'Throw high cards into tricks that someone else wins. Whoever has the most points loses.' } : { de: 'Im Ramsch willst du keine Augen. Spiel kleine Karten aus.', en: 'In Ramsch you do not want points. Lead low cards.' };
    if (isBettel(game)) {
      if (mine) return trick.length ? { de: 'Bleib unter der höchsten Karte im Stich. Kannst du nicht bedienen, wirf deine gefährlichste Karte weg.', en: 'Stay below the highest card in the trick. If you cannot follow, throw away your most dangerous card.' } : { de: 'Spiel etwas Kleines aus, das jemand überbieten muss.', en: 'Lead something low that somebody has to beat.' };
      return trick.length ? { de: 'Halte den Stich klein, bis der Spieler gelegt hat. Liegt er schon sicher darunter, wirf deine hohen Karten ab.', en: 'Keep the trick low until the declarer has played. If they are safely below, throw off your high cards.' } : { de: 'Spiel kleine Karten aus, damit der Spieler drüber muss. Ein einziger Stich, und er hat verloren.', en: 'Lead low cards so that the declarer has to go higher. A single trick and they have lost.' };
    }
    if (!trick.length) {
      if (ace && hand.includes(ace) && !searched(state) && hand.filter((c) => group(c, m) === called).length >= runNeeds(state)) return { de: 'Du darfst davonlaufen: Spiel eine kleine Karte der Ruffarbe, dann muss dein Ass nicht fallen.', en: 'You may run away: lead a low card of the called suit and your ace need not fall.' };
      const own = hand.filter((c) => trumpPower(c, m) >= 0).length;
      const gone = own + state.log.filter((x) => trumpPower(x.card, m) >= 0).length === trumpList(state).length;
      if (gone) return { de: 'Die anderen haben keinen Trumpf mehr. Jetzt gewinnen deine hohen Karten jeden Stich ihrer Farbe.', en: 'The others have no trumps left. Your high cards now win every trick in their suit.' };
      if (state.tisch) return mine ? { de: 'Du brauchst 61 Augen. Mit hohen Trümpfen nimmst du dem Gegner seine Trümpfe ab.', en: 'You need 61 points. High trumps draw the trumps of your opponent.' } : { de: 'Dir reichen 60 Augen. Asse sind gut, solange der Spieler die Farbe offen liegen hat.', en: '60 points are enough for you. Aces are good while the declarer shows cards of that suit.' };
      if (mine && !own) return { de: 'Trumpf hast du keinen mehr. Spiel deine Asse und langen Farben.', en: 'You are out of trumps. Lead your aces and long suits.' };
      if (mine) return { de: 'Als Spielerpartei ziehst du Trumpf. So nimmst du den Gegnern das Stechen.', en: 'On the declaring side you draw trumps, so the opponents cannot ruff.' };
      if (ace && !searched(state)) return { de: 'Als Gegenspieler suchst du das Ruf-Ass: Spiel die Ruffarbe an, dann muss es fallen.', en: 'As an opponent you search for the called ace: lead that suit and it has to appear.' };
      return { de: 'Als Gegenspieler spielst du lieber Farben als Trumpf an. Asse bringen früh sichere Augen.', en: 'As an opponent lead plain suits rather than trumps. Aces bring safe points early.' };
    }
    const g = group(trick[0].card, m);
    if (ace && hand.includes(ace) && !searched(state) && g === called) return { de: 'Wird die Ruffarbe angespielt, muss das gerufene Ass sofort fallen.', en: 'When the called suit is led, the called ace has to be played at once.' };
    const free = !hand.some((c) => group(c, m) === g);
    if (state.tisch && free) return g !== 'T' && hand.some((c) => trumpPower(c, m) >= 0) ? { de: 'Mit Trumpf gewinnst du den Stich, mit allem anderen verlierst du ihn.', en: 'A trump wins the trick, anything else loses it.' } : { de: 'Diesen Stich bekommst du nicht. Wirf etwas Wertloses ab.', en: 'You cannot win this trick. Throw away something worthless.' };
    if (free && !hand.some((c) => trumpPower(c, m) >= 0)) return { de: 'Diesen Stich kannst du nicht gewinnen. Dem Partner gibst du Augen, den anderen etwas Kleines.', en: 'You cannot win this trick. Give points to your partner, but only small cards to the others.' };
    if (free) return { de: 'Ohne passende Farbe darfst du stechen. Gehört der Stich deinem Partner, wirf Augen hinein. Das heißt schmieren.', en: 'Without that suit you may trump. If your partner owns the trick, throw in points instead.' };
    if (g === 'T') return { de: `Trumpf von oben: ${ranking(m).de}. Bei ${m[0] === 'J' ? 'Buben' : m[0] === 'Q' ? 'Damen' : 'Damen und Buben'} zählt die Farbe: Kreuz, Pik, Herz, Karo.`, en: `Trumps from the top: ${ranking(m).en}. Among ${m[0] === 'J' ? 'jacks' : m[0] === 'Q' ? 'queens' : 'queens and jacks'} the suits rank clubs, spades, hearts, diamonds.` };
    return m[0] === 'J' || m[0] === 'Q' ? { de: 'Bedienen heißt: dieselbe Farbe legen. Die Zehn schlägt den König.', en: 'You must follow suit. The ten beats the king.' } : { de: 'Bedienen heißt: dieselbe Farbe legen. Damen und Buben sind immer Trumpf und bedienen keine Farbe.', en: 'You must follow suit. Queens and jacks are always trumps and never follow a plain suit.' };
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, card] = actionId.split(/:(.*)/);
    if (verb === 'legen') return { de: 'deine ersten Karten sind stark', en: 'your first cards are strong' };
    if (verb === 'nicht') return { de: 'deine ersten Karten sind zu schwach', en: 'your first cards are too weak' };
    if (verb === 'blind') return { de: 'ein bisschen Mut gehört dazu', en: 'a little courage is part of the game' };
    if (verb === 'ansehen') return { de: 'mit Karten in der Hand entscheidest du besser', en: 'you decide better once you have seen cards' };
    if (verb === 'weiter') return { de: 'dein Blatt ist dafür zu schwach', en: 'your hand is too weak for that' };
    if (verb === 'spielen') return { de: 'dein Blatt ist gut genug', en: 'your hand is good enough' };
    if (verb === 'hochzeit') return { de: 'allein kannst du mit einem Trumpf wenig ausrichten', en: 'with one trump you cannot do much on your own' };
    if (verb === 'nehmen') return { de: 'mit einem Trumpf mehr ist dein Blatt stark genug', en: 'with one more trump your hand is strong enough' };
    if (verb === 'nein') return { de: 'dein Blatt ist auch mit einem Trumpf mehr zu schwach', en: 'even with one more trump your hand is too weak' };
    if (verb === 'tausch') return { de: 'diese Karte fehlt dir am wenigsten', en: 'you will miss this card the least' };
    if (verb === 'waehl') return { de: 'diese Karte könnte dir viele Augen bringen', en: 'this card might bring you many points' };
    if (verb === 'geben') return { de: 'diese beiden Karten sind für dich am gefährlichsten', en: 'these two cards are the most dangerous for you' };
    if (verb === 'ruf') return { de: 'von dieser Farbe hast du am wenigsten zu verlieren', en: 'you have the least to lose in this suit' };
    if (verb === 'tout' || verb.endsWith('+') || (card && card.endsWith('+'))) return { de: 'du kannst alle Stiche machen', en: 'you can win every trick' };
    if (verb === 'bettel' || verb === 'obettel') return { de: 'du hast fast nur kleine Karten', en: 'you hold almost nothing but low cards' };
    if (['solo', 'wenz', 'geier', 'fwenz', 'fgeier', 'art'].includes(verb)) return { de: 'so sind deine Trümpfe am stärksten', en: 'this makes your trumps strongest' };
    if (CALLS.some((c) => c.id === verb)) return { de: 'du stehst gut, das Spiel zählt dann doppelt', en: 'you are doing well, and the game then counts double' };
    if (verb !== 'karte') return null;
    const { trick, game } = state;
    const m = mode(state);
    const n = state.hands.length;
    const ace = calledAce(state);
    const legal = playable(state, seat);
    if (legal.length === 1) return card === ace && state.hands[seat].length > 1 && trick.length && group(trick[0].card, m) === game.suit ? { de: 'das gerufene Ass muss jetzt fallen', en: 'the called ace has to fall now' } : { de: 'etwas anderes darfst du nicht spielen', en: 'it is the only card you may play' };
    const isT = trumpPower(card, m) >= 0;
    if (game.type === 'ramsch') {
      const after = trickWinner(state, trick.concat({ seat, card }));
      if (!trick.length && (isT || eyes(card) >= 4)) return state.log.length < 3 * n ? { de: 'früh liegen meist noch wenige Augen im Stich', en: 'early on a trick rarely holds many points' } : { de: 'die übrigen Karten sind noch gefährlicher', en: 'your other cards are even riskier' };
      if (!trick.length) return { de: 'damit holst du dir wahrscheinlich keinen Stich', en: 'this is unlikely to win you a trick' };
      return after === seat ? { de: 'der Stich ist hier nicht teuer', en: 'this trick costs you little' } : eyes(card) >= 10 ? { de: 'so wirst du Augen los', en: 'this gets rid of points' } : { de: 'den Stich überlässt du anderen', en: 'you leave this trick to others' };
    }
    const mine = isDeclarer(state, seat);
    if (isBettel(game)) {
      const leads = !trick.length || trickWinner(state, trick.concat({ seat, card })) === seat;
      if (mine) return !trick.length ? { de: 'die wird am ehesten überboten', en: 'this is the most likely to be beaten' } : leads ? { de: 'vielleicht legt noch jemand etwas Höheres', en: 'somebody may still play higher' } : { de: 'damit bleibst du unter dem Stich', en: 'this keeps you below the trick' };
      if (!trick.length) return { de: 'da muss der Spieler vielleicht drüber', en: 'the declarer may have to go higher here' };
      return trick.some((x) => x.seat === game.seat) ? { de: 'der Stich ist entschieden, so wirst du etwas Hohes los', en: 'the trick is settled, so get rid of something high' } : { de: 'so bleibt der Stich für den Spieler gefährlich', en: 'this keeps the trick dangerous for the declarer' };
    }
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
    if (w === seat) return trick.length === n - 1 ? { de: `damit holst du ${pts} Augen`, en: `this wins ${pts} card points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
    const known = publicSides(state);
    const friend = known[w] !== null ? known[w] === mine : seat !== game.seat && mine ? w === game.seat : null;
    if (friend && eyes(card) >= 4) return { de: 'dein Partner liegt vorn, gib ihm Augen', en: 'your partner is winning, add card points' };
    if (friend) return { de: 'dein Partner liegt schon vorn', en: 'your partner is already winning' };
    return eyes(card) >= 10 && n > 2 ? { de: 'den Stich holt wohl noch dein Partner', en: 'your partner will probably still win this trick' } : { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
  }

  /** Ansagen: Was steht gerade zur Wahl? */
  function biddingPrompt(state, seat, active, me) {
    if (state.tisch) return me ? { de: 'Wähle dein Spiel nach den vier offenen Karten', en: 'Choose your game from the four open cards' } : { de: `{s${active}} wählt ein Spiel`, en: `{s${active}} chooses a game` };
    if (!me) return state.muss !== null ? { de: `{s${active}} muss spielen und wählt ein Spiel`, en: `{s${active}} must play and chooses a game` } : { de: `{s${active}} prüft das Blatt`, en: `{s${active}} checks their hand` };
    if (state.farbe) return state.farbe === 'fwenz' ? { de: 'Farbwenz: Welche Farbe wird zusätzlich Trumpf?', en: 'Suit Wenz: which suit becomes trumps as well?' } : { de: 'Farbgeier: Welche Farbe wird zusätzlich Trumpf?', en: 'Suit Geier: which suit becomes trumps as well?' };
    if (state.muss !== null) return state.hands.length === 4 && callable(state.hands[seat]).length ? { de: 'Alle sagen weiter. Mit Kreuz-Dame musst du spielen: Welches Ass rufst du?', en: 'Everyone passed. With the queen of clubs you must play: which ace do you call?' } : { de: 'Alle sagen weiter. Mit Kreuz-Dame musst du spielen: Wähle ein Spiel', en: 'Everyone passed. With the queen of clubs you must play: choose a game' };
    if (state.choosing) return state.tout ? { de: 'Tout: Du musst alle Stiche machen. Welches Spiel?', en: 'Tout: you must win every trick. Which game?' } : { de: 'Was willst du spielen?', en: 'What do you want to play?' };
    const others = spoken(state);
    if (others.length) return { de: `{s${others.at(-1)}} spielt. Hast du ein höheres Spiel oder sagst du weiter?`, en: `{s${others.at(-1)}} wants to play. Do you have a higher game, or do you pass?` };
    return { de: 'Willst du spielen oder sagst du weiter?', en: 'Do you want to play, or do you pass?' };
  }

  function makePrompt(state, seat, active) {
    const { phase, game, trick } = state;
    const me = seat >= 0 && (Array.isArray(active) ? active.includes(seat) : active === seat);
    const m = mode(state);
    if (phase === 'blind') return me ? { de: 'Willst du blind legen? Das vervierfacht das Spiel', en: 'Lay a coin blind? That multiplies the deal by four' } : { de: 'Die anderen überlegen, ob sie blind legen', en: 'The others decide whether to lay a coin blind' };
    if (phase === 'legen') return me ? { de: `Das sind deine ersten ${state.size / 2} Karten. Willst du legen und das Spiel verdoppeln?`, en: `These are your first ${state.size / 2} cards. Lay a coin to double the deal?` } : { de: 'Die anderen überlegen, ob sie legen', en: 'The others decide whether to lay a coin' };
    if (phase === 'neu') return { de: 'Alle sagen weiter. Es wird neu gegeben', en: 'Everyone passed. The cards are dealt again' };
    if (phase === 'sie') return { de: `{s${game.seat}} hat alle vier Damen und alle vier Buben: Sie!`, en: `{s${game.seat}} holds all four queens and all four jacks: Sie!` };
    if (phase === 'kreuz') {
      const [x, y] = state.asse;
      const mate_ = seat === x.seat ? y.seat : seat === y.seat ? x.seat : null;
      if (!y.card) return { de: `Kreuzrunde: {s${x.seat}} hat alle Asse und spielt mit {s${y.seat}} gegenüber`, en: `Cross round: {s${x.seat}} has all the aces and plays with {s${y.seat}} opposite` };
      if (mate_ !== null) return { de: `Kreuzrunde: Du und {s${mate_}} habt die ersten Asse und spielt zusammen`, en: `Cross round: you and {s${mate_}} got the first aces and play together` };
      return { de: `Kreuzrunde: {s${x.seat}} und {s${y.seat}} haben die ersten Asse und spielen zusammen`, en: `Cross round: {s${x.seat}} and {s${y.seat}} got the first aces and play together` };
    }
    if (phase === 'hochzeit') return me ? { de: `{s${state.ehe.von}} bietet eine Hochzeit an. Nimmst du den Trumpf?`, en: `{s${state.ehe.von}} offers a marriage. Do you take the trump?` } : seat === state.ehe.von ? { de: `Du bietest deinen Trumpf an, {s${active}} überlegt`, en: `You offer your trump, {s${active}} is thinking` } : { de: `{s${active}} überlegt, ob die Hochzeit zustande kommt`, en: `{s${active}} thinks about the marriage` };
    if (phase === 'tausch') return me ? { de: `Gib {s${state.ehe.von}} dafür eine Karte, aber keinen Trumpf`, en: `Give {s${state.ehe.von}} a card in return, but no trump` } : { de: `{s${active}} sucht eine Karte zum Tauschen aus`, en: `{s${active}} chooses a card to give back` };
    if (phase === 'schieben') {
      const to = seat >= 0 ? next(state, seat) : 0;
      return me ? { de: `Ramsch! Schieb zwei Karten verdeckt zu {s${to}}`, en: `Ramsch! Pass two cards face down to {s${to}}` } : { de: 'Die anderen schieben noch', en: 'The others are still passing cards' };
    }
    if (phase === 'aufdecken') return { de: 'Die übrigen Karten werden aufgedeckt', en: 'The remaining cards are turned up' };
    if (phase === 'end') return { de: 'Spiel beendet', en: 'Deal over' };
    if (phase === 'ansage') return biddingPrompt(state, seat, active, me);
    if (trick.length === state.hands.length) {
      const w = trickWinner(state, trick);
      const gain = sum(trick, (x) => eyes(x.card));
      if (isBettel(game)) return w === seat ? { de: 'Dein Stich', en: 'Your trick' } : { de: `Stich für {s${w}}`, en: `{s${w}} takes the trick` };
      return w === seat ? { de: `Dein Stich mit ${gain} Augen`, en: `Your trick, ${gain} points` } : { de: `Stich für {s${w}}: ${gain} Augen`, en: `{s${w}} takes the trick, ${gain} points` };
    }
    if (state.flip && state.flip.length && !trick.length) return { de: 'Neue Karten werden aufgedeckt', en: 'New cards are turned up' };
    if (!me) {
      const d = seat >= 0 ? doubling(state, seat) : [];
      if (d.length && d[0].id === 're') return { de: `Stoß von {s${state.stoss}}! {s${active}} ist dran, du darfst Re geben`, en: `Doubled by {s${state.stoss}}! {s${active}} to play, you may redouble` };
      if (d.length && d[0].id !== 'stoss') return { de: `{s${active}} ist dran, du darfst noch einmal verdoppeln`, en: `{s${active}} to play, you may double again` };
      return { de: `{s${active}} ist dran`, en: `{s${active}} to play` };
    }
    const hand = handOf(state, seat);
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
    if (state.tisch && !(g !== 'T' && hand.some((c) => trumpPower(c, m) >= 0))) return { de: `Kein ${what.de} offen: Wirf eine Karte ab`, en: `No ${what.en} open: discard a card` };
    if (g !== 'T' && hand.some((c) => trumpPower(c, m) >= 0)) return { de: `Kein ${what.de}: Stich mit Trumpf oder wirf ab${keep.de}`, en: `No ${what.en}: take it with a trump or discard${keep.en}` };
    return keep.de ? { de: `Kein ${what.de}: Wirf eine Karte ab${keep.de}`, en: `No ${what.en}: discard a card${keep.en}` } : { de: `Kein ${what.de}: Du darfst jede Karte spielen`, en: `No ${what.en}: play any card` };
  }

  /* ---------------------------------------------------------------- */
  /** Optionen der Partie in der Form, in der sie im Zustand liegen. Ältere Spielstände haben nur die ersten vier. */
  function readOptions(o) {
    const own = { ruf: o.tarifruf || 10, solo: o.tarifsolo || 50, extra: o.tarifextra || 10 };
    return {
      weiter: o.weiter || 'neu', geier: !!o.geier, legen: !!o.legen, stoss: o.stoss !== false,
      farbwenz: !!o.farbwenz, farbgeier: !!o.farbgeier, bettel: o.bettel || 'aus', bettelopen: !!o.bettelopen, hochzeit: !!o.hochzeit, kreuz: o.kreuz || 'aus',
      davonlaufen: o.davonlaufen !== false, schieben: !!o.schieben, jungfrau: o.jungfrau !== false,
      tarif: o.tarif === 'eigen' ? own : TARIF[o.tarif] || TARIF.turnier, laufende: o.laufende !== false,
      stossbis: o.stossbis || 're', uebernahme: !!o.uebernahme, blind: !!o.blind,
      stock: !!o.stock, bock: !!o.bock, bocksolo: o.bocksolo || 'alle', bockherz: !!o.bockherz, bock60: !!o.bock60, bockweiter: !!o.bockweiter, bockdauer: o.bockdauer || 'runde',
    };
  }

  return {
    explain,

    /** Für Tests und Werkzeuge: Abrechnung ohne Spielzustand. */
    settle,

    setup(ctx) {
      const o = ctx.options;
      const n = ctx.players;
      const seats = SEATS[n];
      const carry = ctx.carry || {};
      const state = {
        phase: 'ansage', dealer: ctx.dealer, first: (ctx.dealer + 1) % n, size: n === 2 ? 16 : n === 3 ? 8 : o.kurz ? 6 : 8,
        opt: readOptions(o),
        hands: seats.map(() => []), turn: 0, bids: [], legt: [], choosing: false, farbe: null, tout: false, muss: null, game: null,
        trick: [], log: [], winners: [], eyes: seats.map(() => 0), tricks: seats.map(() => 0), stoss: null, re: false, sub: false, hirsch: false,
        stock: carry.stock || 0, gezahlt: 0, bock: carry.bock || 0, kreuz: carry.kreuz || 0, erste: ctx.round <= n, letzte: ctx.round >= ctx.rounds,
      };
      deal(state, ctx);
      return state;
    },

    turn(state) {
      const { phase } = state;
      if (phase === 'blind' || phase === 'legen') return seatsOf(state).filter((s) => state.legt[s] === null);
      if (phase === 'schieben') return seatsOf(state).filter((s) => !state.fertig[s]);
      if (phase === 'ansage' || phase === 'hochzeit' || phase === 'tausch') return state.turn;
      return phase === 'play' && state.trick.length < state.hands.length && !(state.flip && state.flip.length && !state.trick.length) ? state.turn : null;
    },

    auto(state) {
      const { phase } = state;
      if (phase === 'neu') return { id: 'neu', delay: 2200 };
      if (phase === 'sie') return { id: 'sie', delay: 3500 };
      if (phase === 'kreuz') return { id: 'kreuz', delay: 3500 };
      if (phase === 'aufdecken') return { id: 'aufdecken', delay: 900 };
      if (phase !== 'play') return null;
      if (state.trick.length === state.hands.length) return { id: 'einsammeln', delay: TWO(state) ? 1100 : 1300 };
      return state.flip && state.flip.length && !state.trick.length ? { id: 'umdrehen', delay: 350 } : null;   // erst wenn der Stich vorbei ist
    },

    legal(state, seat) {
      const { phase } = state;
      if (phase === 'blind') {
        return state.legt[seat] !== null ? [] : [
          { id: 'blind', label: { de: 'Blind legen (vierfach)', en: 'Lay blind (four times)' }, tone: 'red' },
          { id: 'ansehen', label: { de: 'Erst Karten ansehen', en: 'Look at cards first' }, tone: 'muted', pace: 0.6 },
        ];
      }
      if (phase === 'legen') {
        if (state.legt[seat] !== null) return [];
        return [
          { id: 'legen', label: { de: 'Legen (doppelt)', en: 'Lay a coin (double)' }, tone: 'red' },
          { id: 'nicht', label: { de: 'Nicht legen', en: 'No coin' }, tone: 'muted', pace: 0.6 },
        ];
      }
      if (phase === 'schieben') {
        if (state.fertig[seat]) return [];
        const mine = state.wahl[seat];
        const out = state.hands[seat].filter((c) => mine.length < 2 || mine.includes(c)).map((card) => ({ id: `waehl:${card}`, card, selected: mine.includes(card) }));
        return mine.length === 2 ? out.concat({ id: 'geben', label: { de: 'Karten schieben', en: 'Pass the cards' }, tone: 'gold' }) : out;
      }
      if (phase === 'hochzeit') {
        if (seat !== state.turn) return [];
        // Wer nur Trümpfe hat, könnte nichts zurückgeben.
        const able = state.hands[seat].some((c) => trumpPower(c, 'H') < 0);
        return [...(able ? [{ id: 'nehmen', label: { de: 'Hochzeit annehmen', en: 'Accept the marriage' }, tone: 'gold' }] : []), { id: 'nein', label: { de: 'Weiter', en: 'Pass' }, tone: 'muted', pace: 0.7 }];
      }
      if (phase === 'tausch') return seat === state.turn ? state.hands[seat].filter((c) => trumpPower(c, 'H') < 0).map((card) => ({ id: `tausch:${card}`, card })) : [];
      if (phase === 'ansage') {
        if (seat !== state.turn) return [];
        const list = choices(state, seat);
        if (!state.choosing) {
          const also = spoken(state).length > 0;
          return [
            { id: 'weiter', label: { de: 'Weiter', en: 'Pass' }, tone: 'muted', pace: 0.7 },
            ...(canMarry(state, seat) ? [{ id: 'hochzeit', label: { de: 'Hochzeit anbieten', en: 'Offer a marriage' }, tone: 'blue' }] : []),
            { id: 'spielen', label: also ? { de: 'Ich spiele auch …', en: 'I play too …' } : { de: 'Ich spiele …', en: 'I play …' }, tone: 'gold' },
          ];
        }
        const back = { id: 'zurueck', label: { de: 'Zurück', en: 'Back' }, tone: 'muted' };
        const now = list.map((id) => ({ id, ...parse(id) })).filter((g) => g.tout === state.tout);
        // Farbwenz und Farbgeier fragen erst danach nach der Farbe, sonst wären es zu viele Knöpfe.
        if (state.farbe) return now.filter((g) => g.type === state.farbe).map((g) => ({ id: g.id, label: SUIT_NAMES[g.suit], icon: g.suit, group: state.farbe === 'fwenz' ? { de: 'Farbwenz mit', en: 'Suit Wenz with' } : { de: 'Farbgeier mit', en: 'Suit Geier with' } })).concat(back);
        const out = [];
        const calling = { de: 'Rufspiel auf das Ass von', en: 'Rufspiel, calling the ace of' };
        // Knöpfe ohne Überschrift stehen zuletzt. Mehr Überschriften passen im flachen Querformat nicht.
        const rest = [];
        for (const g of now) {
          if (g.type === 'ruf') out.push({ id: g.id, label: SUIT_NAMES[g.suit], icon: g.suit, group: calling });
          else if (g.type === 'solo') out.push({ id: g.id, label: SUIT_NAMES[g.suit], icon: g.suit, group: { de: 'Solo mit Trumpf', en: 'Solo with trumps' } });
          else if (g.type === 'fwenz' || g.type === 'fgeier') { if (!rest.some((x) => x.id === `art:${g.type}`)) rest.push({ id: `art:${g.type}`, label: g.type === 'fwenz' ? { de: 'Farbwenz …', en: 'Suit Wenz …' } : { de: 'Farbgeier …', en: 'Suit Geier …' }, tone: 'blue' }); } else rest.push({ id: g.id, label: gameName(g), tone: 'blue' });
        }
        if (state.muss === null && !state.tisch) {
          // Ist nur noch ein Tout hoch genug, gibt es nichts umzuschalten.
          if (list.some((id) => id.endsWith('+')) && list.some((id) => !id.endsWith('+'))) rest.push({ id: 'tout', label: { de: 'Tout: alle Stiche', en: 'Tout: every trick' }, selected: state.tout, tone: 'red' });
          rest.push(back);
        }
        return out.concat(rest);
      }
      if (phase !== 'play' || state.trick.length === state.hands.length || this.auto(state)) return [];
      const cards = seat === state.turn ? playable(state, seat).map((card) => ({ id: `karte:${card}`, card })) : [];
      return cards.concat(doubling(state, seat));
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(/:(.*)/);
      const n = state.hands.length;

      if (state.phase === 'blind') {
        // Bis alle entschieden haben, merkt sich 'nein' nur, dass dieser Sitz erst schauen will.
        state.legt[seat] = verb === 'blind' ? 'blind' : 'nein';
        if (verb === 'blind') ctx.emit({ type: 'say', sound: 'stake', seat, text: { de: 'Ich lege blind!', en: 'Blind!' } });
        if (state.legt.some((x) => x === null)) return;
        state.legt = state.legt.map((x) => (x === 'blind' ? x : null));
        if (state.legt.every((x) => x === 'blind')) openBidding(state, ctx); else state.phase = 'legen';
        return;
      }
      if (state.phase === 'legen') {
        state.legt[seat] = verb === 'legen';
        if (verb === 'legen') ctx.emit({ type: 'say', sound: 'stake', seat, text: { de: 'Ich lege!', en: 'I lay a coin!' } });
        if (state.legt.every((x) => x !== null)) openBidding(state, ctx);
        return;
      }

      if (state.phase === 'neu') {
        // Turnierregel des BSV (5.2.5): Derselbe Geber gibt noch einmal.
        if (state.opt.stock) { const each = tarifOf(state).ruf; state.stock = (state.stock || 0) + n * each; state.gezahlt = (state.gezahlt || 0) + each; }
        if (state.opt.bock && state.opt.bockweiter) state.bock = Math.max(state.bock || 0, around(state));
        deal(state, ctx);
        return;
      }
      if (state.phase === 'sie') { state.phase = 'end'; return; }
      if (state.phase === 'kreuz') { begin(state, { type: 'kreuz', suit: null, tout: false, seat: state.asse[0].seat, mate: state.asse[1].seat }, ctx); return; }
      if (state.phase === 'aufdecken') {
        for (const l of state.tisch) for (const x of l) x.auf = true;
        state.flip = [];
        state.phase = 'play';
        ctx.emit({ type: 'flip' });
        return;
      }

      if (state.phase === 'schieben') {
        const mine = state.wahl[seat];
        if (verb === 'waehl') { state.wahl[seat] = mine.includes(arg) ? mine.filter((c) => c !== arg) : mine.concat(arg); return; }
        state.fertig[seat] = true;
        if (state.fertig.some((x) => !x)) return;
        state.geschoben = state.wahl;
        state.hands = state.hands.map((h, s) => h.filter((c) => !state.wahl[s].includes(c)).concat(state.wahl[(s + n - 1) % n]));
        state.wahl = null;
        ctx.emit({ type: 'sound', name: 'swap' });
        begin(state, { type: 'ramsch', suit: null, tout: false, seat: null }, ctx);
        return;
      }

      if (state.phase === 'hochzeit') {
        const { ehe } = state;
        if (verb === 'nehmen') {
          ehe.an = seat;
          state.hands[ehe.von] = state.hands[ehe.von].filter((c) => c !== ehe.trumpf);
          state.hands[seat].push(ehe.trumpf);
          state.phase = 'tausch';
          ctx.emit({ type: 'say', sound: 'pair', seat, text: { de: 'Ich nehme!', en: 'I accept!' } });
          return;
        }
        ctx.emit({ type: 'say', sound: 'pass', seat, text: { de: 'Weiter', en: 'Pass' } });
        state.turn = next(state, seat);
        if (state.turn === ehe.von) offer(state, ehe.rest, ctx);
        return;
      }
      if (state.phase === 'tausch') {
        const { ehe } = state;
        ehe.zurueck = arg;
        state.hands[seat] = state.hands[seat].filter((c) => c !== arg);
        state.hands[ehe.von].push(arg);
        ctx.emit({ type: 'sound', name: 'swap' });
        begin(state, { type: 'hochzeit', suit: null, tout: false, seat, mate: ehe.von }, ctx);
        forget(state, null);
        return;
      }

      if (state.phase === 'ansage') {
        if (verb === 'spielen') { state.choosing = true; state.tout = !choices(state, seat).some((id) => !id.endsWith('+')); return; }
        if (verb === 'art') { state.farbe = arg; return; }
        if (verb === 'zurueck') { if (state.farbe) state.farbe = null; else { state.choosing = false; state.tout = false; } return; }
        if (verb === 'tout') { state.tout = !state.tout; return; }
        const also = spoken(state).length > 0;
        state.choosing = false;
        state.farbe = null;
        state.tout = false;
        state.bids[seat] = actionId;
        if (state.muss !== null || state.tisch) { begin(state, parse(actionId, seat, state.opt), ctx); return; }
        const text = actionId === 'weiter' ? { de: 'Weiter', en: 'Pass' } : actionId === 'hochzeit' ? { de: 'Hochzeit!', en: 'Marriage!' } : also ? { de: 'Ich spiele auch', en: 'I play too' } : { de: 'Ich spiele', en: 'I play' };
        ctx.emit({ type: 'say', sound: actionId === 'weiter' ? 'pass' : 'bid', seat, text });
        state.turn = next(state, seat);
        if (state.turn === state.first) resolveBids(state, ctx);
        return;
      }

      const call = CALLS.find((c) => c.id === verb);
      if (call) {
        if (verb === 'stoss') state.stoss = seat; else state[verb] = true;
        ctx.emit({ type: 'say', sound: verb === 'stoss' ? 'double' : 'redouble', seat, text: call.say });
        return;
      }

      if (verb === 'karte') {
        const before = publicPartner(state);
        state.hands[seat] = state.hands[seat].filter((c) => c !== arg);
        if (state.tisch) {
          const x = state.tisch[seat].find((y) => y.o === arg);
          x.o = null;
          if (x.u) state.flip.push([seat, state.tisch[seat].indexOf(x)]);
        }
        state.trick.push({ seat, card: arg });
        state.log.push({ seat, card: arg });
        state.turn = next(state, seat);
        const now = publicPartner(state);
        if (before === null && now !== null) {
          ctx.emit({ type: 'bonus', sound: 'pair', seat: now, text: arg === calledAce(state) ? { de: 'Mitspieler!', en: 'Partner!' } : { de: 'Davongelaufen!', en: 'Ran away!' } });
        }
        return;
      }

      if (verb === 'umdrehen') {
        for (const [s, i] of state.flip) { const x = state.tisch[s][i]; x.o = x.u; x.u = null; }
        state.flip = [];
        ctx.emit({ type: 'flip' });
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
        // Ein Tout ist mit dem ersten verlorenen Stich vorbei, ein Bettel mit dem ersten gewonnenen.
        if (state.winners.length === state.size || (game.tout && winner !== game.seat) || (isBettel(game) && winner === game.seat)) state.phase = 'end';
      }
    },

    /** Falsche Karte bei der Spielhilfe „Foul“. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'end'; } },

    result(state) {
      if (state.phase !== 'end') return null;
      const g = state.game;
      if (g.type === 'ramsch') return settleTable(state, ramschResult(state));
      const seats = seatsOf(state);
      const foes = seats.length - 1;
      const mine = seats.map((s) => isDeclarer(state, s)); const foul = state.foul ?? null;   // Spielhilfe „Foul“: Die Partei des Fehlers verliert, ohne Schneider und Schwarz
      const own = sum(seats, (s) => (mine[s] ? state.eyes[s] : 0));
      const single = !PAIRS.includes(g.type);
      const bettel = isBettel(g);
      const least = sixty(state);
      const { won, steps, value } = settle({
        type: g.type, tout: foul === null && g.tout, size: state.size, muss: least, tarif: tarifOf(state),
        eyes: foul === null ? own : mine[foul] ? 59 : 62, tricks: foul !== null ? (bettel && !mine[foul] ? 0 : 1) : sum(seats, (s) => (mine[s] ? state.tricks[s] : 0)),
        runs: g.type === 'sie' ? 8 : runners(state).n, stoss: state.stoss !== null, re: state.re, sub: state.sub, hirsch: state.hirsch, ...coins(state), bock: state.bock > 0,
      });
      const lines = steps.slice();
      if (single && foes > 1) lines.push({ label: won ? { de: `${foes === 3 ? 'Drei' : 'Zwei'} Gegner zahlen`, en: `${foes === 3 ? 'Three' : 'Two'} opponents pay` } : { de: `An ${NUMBER[foes].de} Gegner`, en: `To ${NUMBER[foes].en} opponents` }, value: `× ${foes}` });
      const name = gameName(g);
      const end = won ? { de: 'gewonnen', en: 'won' } : { de: 'verloren', en: 'lost' };
      let title;
      if (g.type === 'sie') title = { de: `Sie! {s${g.seat}} hat alle Damen und Buben`, en: `Sie! {s${g.seat}} holds all queens and jacks` };
      else if (g.tout) title = won ? { de: `${name.de} gewonnen, alle Stiche`, en: `${name.en} won with every trick` } : { de: `${name.de} verloren im ${state.winners.length}. Stich`, en: `${name.en} lost in trick ${state.winners.length}` };
      else if (bettel) title = won ? { de: `${name.de} gewonnen, kein Stich`, en: `${name.en} won without a trick` } : { de: `${name.de} verloren im ${state.winners.length}. Stich`, en: `${name.en} lost in trick ${state.winners.length}` };
      else title = { de: `${name.de} ${end.de} mit ${own} zu ${120 - own}`, en: `${name.en} ${end.en}, ${own} to ${120 - own}` };
      if (bettel && foul !== null) title = { de: `${name.de} ${end.de}`, en: `${name.en} ${end.en}` };
      const out = {
        points: seats.map((s) => (mine[s] === won ? 1 : -1) * value * (single && s === g.seat ? foes : 1)),
        winners: seats.filter((s) => mine[s] === won),
        title, lines, total: single ? `${won ? '' : '−'}${foes * value}` : String(value),
      };
      const feats = won && single && foes > 1 && foul === null ? [g.type === 'solo' && 'solo', g.type === 'wenz' && 'wenz', state.tricks[g.seat] === state.size && 'schwarz'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      if (won && !single && foul === null) feats.push('ruf'); if (won && !bettel && foul === null && own > 90) feats.push('schneider');
      if (feats.length) out.feats = seats.map((s) => (s === g.seat ? feats : []));
      if (single) out.totalSeat = g.seat;
      else out.notes = [{ de: `Spieler und Mitspieler: ${pair(state, true)}. Gegenspieler: ${pair(state, false)}.`, en: `Declarer and partner: ${pair(state, true)}. Opponents: ${pair(state, false)}.` }];
      if (least && own === 60) out.notes = (out.notes || []).concat(state.muss !== null ? { de: 'Im Muss-Spiel genügen der Spielerpartei 60 Augen.', en: 'In a forced game 60 points are enough for the declaring side.' } : { de: 'Mit dem Stoß haben die Gegner das Spiel übernommen, sie hätten 61 gebraucht.', en: 'By doubling, the opponents took over the game and would have needed 61.' });
      return settleTable(state, out, won, own);
    },

    view(state, seat) {
      const { phase, game, trick } = state;
      const active = this.turn(state);
      const me = seat >= 0 && (Array.isArray(active) ? active.includes(seat) : seat === active);
      const m = mode(state);
      const known = publicSides(state);
      const seatList = seatsOf(state);
      const partner = game && game.type === 'ruf' && seat >= 0 && partnerOf(state) === seat;
      const bettel = isBettel(game);
      // Beim offenen Bettel liegen die Karten des Spielers nach dem ersten Stich für alle da.
      const laidOpen = game && game.type === 'obettel' && state.winners.length > 0 ? game.seat : null;

      const zones = seatList.map((s) => {
        const hand = state.hands[s];
        if (state.tisch) {
          const cards = [];
          state.tisch[s].forEach((x, i) => {
            if (x.u) cards.push({ id: `?u${s}-${i}`, face: null, slot: i, under: true });
            if (x.o) cards.push(x.auf ? show(x.o, { slot: i }) : { id: `?o${s}-${i}`, face: null, slot: i });
          });
          return { id: `hand${s}`, kind: 'grid', owner: s, cols: 4, cards };
        }
        let cards;
        if (phase === 'blind') cards = kit.hide(hand.length, `h${s}-`);
        else if (s === seat && phase === 'legen') {
          const half = state.size / 2;
          cards = state.legt[s] === 'blind' ? kit.hide(hand.length, `h${s}-`) : sortHand(hand.slice(0, half), m).map((c) => show(c)).concat(kit.hide(half, `h${s}-`));
        } else if (phase === 'kreuz') {
          // Das offene Ass schaut heraus, auch aus der eigenen Hand.
          const ace = state.asse.find((x) => x.seat === s && x.card);
          cards = s === seat ? sortHand(hand, m).map((c) => show(c, ace && ace.card === c ? { up: true } : undefined)) : kit.hide(hand.length - (ace ? 1 : 0), `h${s}-`).concat(ace ? [show(ace.card, { up: true })] : []);
        } else cards = s === seat || s === laidOpen || (phase === 'sie' && s === game.seat) ? sortHand(hand, m).map((c) => show(c)) : kit.hide(hand.length, `h${s}-`);
        return { id: `hand${s}`, kind: 'hand', owner: s, ...(s === laidOpen && s !== seat ? { open: true } : {}), cards };
      });
      zones.push({ id: 'stich', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });

      const calls = game ? CALLS.slice(0, doubled(state)) : [];
      const seats = seatList.map((s) => {
        const badges = [];
        if (['ansage', 'neu', 'hochzeit', 'tausch'].includes(phase)) {
          const first = spoken(state)[0];
          if (state.muss === s) badges.push({ text: { de: 'Muss spielen', en: 'Must play' }, tone: 'gold' });
          else if (state.bids[s] === 'hochzeit') badges.push({ text: { de: 'Hochzeit', en: 'Marriage' }, tone: 'blue' });
          else if (state.bids[s]) badges.push(state.bids[s] === 'weiter' ? { text: { de: 'Weiter', en: 'Pass' }, tone: 'muted' } : { text: s === first ? { de: 'Spielt', en: 'Plays' } : { de: 'Spielt auch', en: 'Plays too' }, tone: 'gold' });
        } else if (phase === 'kreuz') {
          if (state.asse.some((x) => x.seat === s)) badges.push({ text: { de: 'Ass', en: 'Ace' }, tone: 'gold' });
        } else if (phase === 'schieben') {
          if (state.fertig[s]) badges.push({ text: { de: 'Fertig', en: 'Ready' }, tone: 'green' });
        } else if (game && game.type !== 'ramsch') {
          if (s === game.seat) badges.push({ text: { de: 'Spieler', en: 'Declarer' }, tone: 'gold' });
          else if (s === game.mate) badges.push({ text: { de: 'Mitspieler', en: 'Partner' }, tone: 'gold' });
          else if (game.type === 'ruf') {
            if (known[s] === true) badges.push({ text: { de: 'Mitspieler', en: 'Partner' }, tone: 'gold' });
            else if (s === seat && partner) badges.push({ text: { de: 'Du bist Mitspieler', en: 'You are the partner' }, tone: 'gold' });
            else if (s === seat) badges.push({ text: { de: 'Du bist Gegenspieler', en: 'You are an opponent' }, tone: 'blue' });
            // Auf den schmalen Schildern der anderen steht nur, was mir hilft: Wer gehört zu mir?
            else if (known[s] === false && seat >= 0 && !partner && seat !== game.seat) badges.push({ text: { de: 'Partner', en: 'Partner' }, tone: 'blue' });
          }
          calls.forEach((c, i) => { if (s === (i % 2 ? game.seat : state.stoss)) badges.push({ text: c.badge, tone: 'red' }); });
        }
        if (state.legt[s] === 'blind') badges.push({ text: { de: 'Blind gelegt', en: 'Laid blind' }, tone: 'green' });
        else if (state.legt[s] === true) badges.push({ text: { de: 'Gelegt', en: 'Coin laid' }, tone: 'green' });
        return { cards: state.hands[s].length, tricks: state.tricks[s], points: state.eyes[s], badges };
      });

      const facts = [];
      if (game) {
        facts.push({ label: { de: 'Spiel', en: 'Game' }, value: gameName(game) });
        const suited = m[1] ? SUIT_NAMES[m[1]] : null;
        if (game.type === 'ruf') facts.push({ label: { de: 'Ruf-Ass', en: 'Called ace' }, value: SUIT_NAMES[game.suit], icon: game.suit });
        else if (game.type !== 'sie') {
          facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, ...(m === 'N' ? { value: { de: 'keiner', en: 'none' } }
            : m[0] === 'J' ? { value: suited ? { de: `Buben, ${suited.de}`, en: `jacks, ${lower(suited.en)}` } : { de: 'nur Buben', en: 'jacks only' }, ...(suited ? { icon: m[1] } : {}) }
              : m[0] === 'Q' ? { value: suited ? { de: `Damen, ${suited.de}`, en: `queens, ${lower(suited.en)}` } : { de: 'nur Damen', en: 'queens only' }, ...(suited ? { icon: m[1] } : {}) } : { value: SUIT_NAMES[m], icon: m }) });
        }
        if (game.seat !== null) facts.push({ label: { de: 'Spieler', en: 'Declarer' }, seat: game.seat });
      } else if (phase === 'ansage' && state.hands.length === 4) facts.push({ label: { de: 'Trumpf im Rufspiel', en: 'Trumps in a Rufspiel' }, value: { de: 'Damen, Buben, Herz', en: 'queens, jacks, hearts' } });
      if (state.stock > 0) facts.push({ label: { de: 'Im Stock', en: 'In the pot' }, value: String(state.stock) });
      if (state.bock > 0) facts.push({ label: { de: 'Bockrunde', en: 'Bock round' }, value: state.bock === 1 ? { de: 'dieses Spiel', en: 'this deal' } : { de: `noch ${state.bock} Spiele`, en: `${state.bock} deals left` } });

      /* Was das Spiel nach heutigem Stand mindestens wert ist */
      const laid = coins(state);
      let score = null;
      if (game) {
        const tarif = tarifOf(state);
        const left = game.type === 'ramsch' ? tarif.ruf : baseOf(game.type, tarif) * (game.tout || game.type === 'obettel' ? 2 : 1);
        const right = 2 ** (doubled(state) + laid.legt + 2 * laid.blind + (state.bock > 0 ? 1 : 0));
        score = {
          left, right, op: '×', total: left * right,
          leftLabel: game.tout ? { de: 'Tarif Tout', en: 'Tout rate' } : { de: 'Grundtarif', en: 'Base rate' },
          rightLabel: right > 1 ? { de: 'Verdoppelt', en: 'Doubled' } : { de: 'Faktor', en: 'Factor' },
        };
      }

      /* Augen der Parteien erst, wenn alle Parteien offen liegen */
      let meters = [];
      if (game && game.type === 'ramsch') meters = seatList.map((s) => ({ label: { de: 'Augen', en: 'Points' }, seat: s, value: state.eyes[s], max: 120 }));
      else if (game && game.type !== 'sie' && !game.tout && !bettel && known.every((x) => x !== null)) {
        const need = sixty(state) ? 60 : 61;
        const two = PAIRS.includes(game.type);
        meters = [true, false].map((side) => ({
          label: side ? (two ? { de: 'Augen Spielerpartei', en: 'Declaring side' } : { de: 'Augen Spieler', en: 'Declarer' }) : state.tisch ? { de: 'Augen Gegner', en: 'Opponent' } : { de: 'Augen Gegenspieler', en: 'Opponents' },
          value: sum(seatList, (s) => (known[s] === side ? state.eyes[s] : 0)), max: 120, goal: side ? need : 121 - need,
          mine: seat >= 0 && known[seat] === side,
        }));
      }

      const n = state.winners.length;
      const k = seatList.length;
      return {
        phase, prompt: makePrompt(state, seat, active), tip: me ? tip(state, seat) : null, seats, zones, facts, score, meters,
        lastTrick: n ? { winner: state.winners[n - 1], cards: state.log.slice((n - 1) * k, n * k).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    /**
     * Verteilt alles, was seat nicht sehen kann, neu. Berücksichtigt nicht bediente Farben,
     * die Regeln ums Ruf-Ass, Stoß, das Muss-Spiel, getauschte und geschobene Karten und offene Asse.
     */
    determinize(state, seat, rng) {
      const s = copy(state);
      if (s.phase === 'end' || s.phase === 'sie') return s;
      const seats = seatsOf(s);
      const n = seats.length;
      if (s.tisch) {
        // Zu zweit ist für beide dasselbe verdeckt: was umgedreht auf dem Tisch liegt.
        const holes = s.tisch.flatMap((l) => l.flatMap((x) => [...(x.u ? [[x, 'u']] : []), ...(x.o && !x.auf ? [[x, 'o']] : [])]));
        const mixed = kit.shuffle(holes.map(([x, key]) => x[key]), rng);
        holes.forEach(([x, key], i) => { x[key] = mixed[i]; });
        s.hands = s.tisch.map((l) => l.flatMap((x) => [x.o, x.u]).filter(Boolean));
        return s;
      }
      const g = s.game;
      // Der offene Bettel liegt nach dem ersten Stich auf dem Tisch.
      const shown = g && g.type === 'obettel' && s.winners.length ? g.seat : null;
      const others = seats.filter((x) => x !== seat && x !== shown);
      const sight = s.phase === 'blind' || (s.phase === 'legen' && s.legt[seat] === 'blind') ? 0 : s.phase === 'legen' ? s.size / 2 : s.size + 1;
      if (s.turn !== seat) { s.choosing = s.muss !== null && s.phase === 'ansage'; s.tout = false; s.farbe = null; }

      // Beim Legen kennt man die eigene zweite Hälfte noch nicht.
      const pool = s.hands[seat].slice(sight);
      const room = {};
      for (const o of others) { pool.push(...s.hands[o]); room[o] = s.hands[o].length; }
      if (s.phase === 'legen' || s.phase === 'blind') {
        const mixed = kit.shuffle(pool, rng);
        s.hands[seat] = s.hands[seat].slice(0, sight).concat(mixed.splice(0, s.size - sight));
        for (const o of others) s.hands[o] = mixed.splice(0, room[o]);
        return s;
      }

      const m = mode(s);
      const gone = g ? voids(s) : seats.map(() => ({}));
      if (s.phase === 'tausch') gone[s.ehe.von].T = true;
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

      /** Karten, von denen seat weiß, wer sie hat: der Muss-Ober, offene Asse, selbst Getauschtes und Geschobenes. */
      const sure = {};
      if (s.muss !== null && s.muss !== seat) sure['CQ.0'] = s.muss;
      if (s.asse) for (const x of s.asse) if (x.card) sure[x.card] = x.seat;
      if (s.ehe && seat === s.ehe.von && s.ehe.an !== null) sure[s.ehe.trumpf] = s.ehe.an;
      if (s.ehe && seat === s.ehe.an && s.ehe.zurueck) sure[s.ehe.zurueck] = s.ehe.von;
      if (s.geschoben) for (const c of s.geschoben[seat] || []) sure[c] = next(s, seat);

      // Wer eine Hochzeit angeboten hat, hält genau einen Trumpf. Welchen, wird gelost.
      const forced = [];
      const only = {};
      const wed = s.phase === 'ansage' || s.phase === 'hochzeit' ? others.filter((o) => s.bids[o] === 'hochzeit') : [];
      if (wed.length) {
        const trumps = kit.shuffle(pool.filter((c) => trumpPower(c, 'H') >= 0 && sure[c] === undefined), rng);
        for (const o of wed) { only[o] = trumps.pop(); forced.push([only[o], o]); }
      }

      const allowed = (card, o) => {
        if (g && gone[o][group(card, m)]) return false;
        if (s.phase === 'tausch' && gone[o][group(card, 'H')]) return false;
        if (o in only) return card === only[o] || trumpPower(card, 'H') < 0;
        if (card === ace) return holder !== null ? o === holder : !barred[o];
        return true;
      };
      const options = new Map(pool.map((c) => [c, others.includes(sure[c]) ? [sure[c]] : others.filter((o) => allowed(c, o))]));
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
      for (let i = 0; i < 12 && !found; i++) found = attempt(forced);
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

      // Was andere heimlich getauscht oder ausgesucht haben, bleibt unbekannt.
      if (s.ehe && s.ehe.an === null && s.ehe.von !== seat) s.ehe.trumpf = only[s.ehe.von];
      else if (s.ehe && seat !== s.ehe.von && seat !== s.ehe.an) { s.ehe.trumpf = null; s.ehe.zurueck = null; }
      if (s.geschoben) s.geschoben = s.geschoben.map((x, i) => (i === seat ? x : null));
      if (s.wahl) for (const o of others) s.wahl[o] = s.fertig[o] ? kit.shuffle(s.hands[o], rng).slice(0, 2) : [];

      // Geheime Ansagen neu auswürfeln: Der Erste hat meist ein Rufspiel, jeder Weitere etwas Höheres.
      if (s.phase === 'hochzeit') for (const o of spoken(s)) if (o !== seat) s.bids[o] = `ruf:${callable(s.hands[o])[0] || 'C'}`;
      if (s.phase === 'ansage' && s.muss === null) {
        spoken(s).forEach((o, i) => {
          if (o === seat) return;
          const calls = n === 4 ? callable(s.hands[o]) : [];
          if (i === 0 && calls.length && rng() < 0.9) s.bids[o] = `ruf:${calls[Math.floor(rng() * calls.length)]}`;
          else s.bids[o] = i < 2 && rng() < 0.5 ? 'wenz' : `solo:${SOLO_SUITS[Math.floor(rng() * 4)]}${i > 2 ? '+' : ''}`;
        });
      }
      return s;
    },
  };
};
