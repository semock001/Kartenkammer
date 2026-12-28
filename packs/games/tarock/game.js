/*
 * Tarock: Königrufen zu viert mit 54 Karten, wie es in österreichischen Gasthäusern üblich ist,
 * dazu die verbreiteten Hausregeln als Optionen.
 *
 * Ablauf: lizit → [wahl] → [ruf] → [talon] → [ablegen] → [mit] → ansagen → play → end
 *   lizit    reihum Spiele bieten; wahl: Alle haben gepasst, die Vorhand sucht sich ein Spiel aus
 *   ruf      der Spieler nennt einen König; talon: eine Hälfte nehmen; ablegen: Karten zurücklegen
 *   mit      Hausregel: Andere spielen auch einen Piccolo oder Bettler
 *   ansagen  Prämien ansagen und Kontra geben
 *
 * Gezählt wird in Dritteln: Drei Karten zusammen sind immer ihr Wert weniger zwei. Rechnet man
 * jeder Karte zwei Drittel ab, darf man die Karten einzeln zählen. Alle Karten zusammen sind 210 Drittel, also 70 Punkte.
 *
 * Wer Partner ist, steht nirgends im Zustand. Es wird immer aus dem gerufenen König abgeleitet,
 * damit nichts auseinanderlaufen kann. state.sides nennt nur, wer sich durch Ansagen verraten hat.
 */
export default (kit) => {
  const { show, sum, tarock, SUIT_NAMES, RANK_NAMES } = kit;

  const SEATS = [0, 1, 2, 3];
  const SUITS = ['H', 'D', 'S', 'C'];
  const PLAIN = { C: '789TJNQK', S: '789TJNQK', H: '432AJNQK', D: '432AJNQK' };
  const PAGAT = 'T1.0'; const MOND = 'T21.0'; const SKUES = 'T0.0';
  const TRULL = [PAGAT, MOND, SKUES];

  /** Wert einer Karte in Drittelpunkten: König und Trull 4⅓, Dame 3⅓, Reiter 2⅓, Bube 1⅓, alle anderen ⅓. */
  const thirds = (card) => (card[0] === 'T' ? (TRULL.includes(card) ? 13 : 1) : { K: 13, Q: 10, N: 7, J: 4 }[card[1]] || 1);
  const isT = (card) => card[0] === 'T';
  /** Stärke innerhalb von Tarock oder Farbe. Der Sküs steht über Tarock 21. */
  const power = (card) => (isT(card) ? tarock(card) || 22 : PLAIN[card[0]].indexOf(card[1]));

  /* ---------------------------------------------------------------- */
  /* Die Spiele                                                        */
  /* ---------------------------------------------------------------- */
  /**
   * rank: Reihenfolge beim Lizitieren (0: nur die Vorhand, wenn alle passen) · mate: mit gerufenem König · talon: so viele
   * Karten nimmt der Spieler · bird: dieses Tarock ist mit angesagt · aim: genau so viele Stiche · plain: Tarock sticht nicht · open: Blatt liegt offen
   */
  const KINDS = {
    rufer: { rank: 0, mate: true, talon: 3, de: 'Rufer', en: 'Rufer' },
    trischaken: { rank: 0, low: true, de: 'Trischaken', en: 'Trischaken' },
    sechser: { rank: 0, talon: 6, de: 'Sechserdreier', en: 'Sechserdreier' },
    piccolo: { rank: 1, low: true, aim: 1, de: 'Piccolo', en: 'Piccolo' },
    zwiccolo: { rank: 2, low: true, aim: 2, de: 'Zwiccolo', en: 'Zwiccolo' },
    solorufer: { rank: 3, mate: true, talon: 0, de: 'Solorufer', en: 'Solorufer' },
    pagatrufer: { rank: 4, mate: true, talon: 3, bird: 'pagat', de: 'Pagatrufer', en: 'Pagatrufer' },
    uhurufer: { rank: 5, mate: true, talon: 3, bird: 'uhu', de: 'Uhurufer', en: 'Uhurufer' },
    kakadurufer: { rank: 6, mate: true, talon: 3, bird: 'kakadu', de: 'Kakadurufer', en: 'Kakadurufer' },
    maraburufer: { rank: 7, mate: true, talon: 3, bird: 'marabu', de: 'Maraburufer', en: 'Maraburufer' },
    bettler: { rank: 8, low: true, aim: 0, de: 'Bettler', en: 'Bettler' },
    dreier: { rank: 9, talon: 3, de: 'Dreier', en: 'Dreier' },
    farbendreier: { rank: 10, talon: 3, plain: true, de: 'Farbendreier', en: 'Farbendreier' },
    piccolo_offen: { rank: 11, low: true, aim: 1, open: true, de: 'Piccolo offen', en: 'open Piccolo' },
    zwiccolo_offen: { rank: 12, low: true, aim: 2, open: true, de: 'Zwiccolo offen', en: 'open Zwiccolo' },
    bettler_offen: { rank: 13, low: true, aim: 0, open: true, de: 'Bettler offen', en: 'open Bettler' },
    farbensolo: { rank: 14, talon: 0, plain: true, de: 'Farbensolo', en: 'Farbensolo' },
    solodreier: { rank: 15, talon: 0, de: 'Solodreier', en: 'Solodreier' },
  };
  const TYPES = Object.keys(KINDS);
  /** Tarife: was ein Spiel jedem Gegner gegenüber wert ist. */
  const RATES = {
    ueblich: { rufer: 1, trischaken: 1, sechser: 3, piccolo: 2, zwiccolo: 2, solorufer: 2, bettler: 2, dreier: 3, farbendreier: 4, piccolo_offen: 4, zwiccolo_offen: 4, bettler_offen: 4, farbensolo: 5, solodreier: 6 },
    klein: { rufer: 1, trischaken: 1, sechser: 2, piccolo: 1, zwiccolo: 1, solorufer: 1, bettler: 1, dreier: 2, farbendreier: 2, piccolo_offen: 2, zwiccolo_offen: 2, bettler_offen: 2, farbensolo: 3, solodreier: 3 },
    hoch: { rufer: 1, trischaken: 1, sechser: 4, piccolo: 2, zwiccolo: 2, solorufer: 2, bettler: 3, dreier: 4, farbendreier: 5, piccolo_offen: 5, zwiccolo_offen: 5, bettler_offen: 6, farbensolo: 8, solodreier: 8 },
  };
  /** Die vier Vögel: Tarock 1 bis 4 gewinnen den letzten, vorletzten, drittletzten und viertletzten Stich. */
  const BIRDS = { pagat: { card: PAGAT, trick: 11, value: 1 }, uhu: { card: 'T2.0', trick: 10, value: 2 }, kakadu: { card: 'T3.0', trick: 9, value: 3 }, marabu: { card: 'T4.0', trick: 8, value: 4 } };
  const CALLS = {
    pagat: { de: 'Pagat', en: 'Pagat' }, uhu: { de: 'Uhu', en: 'Uhu' }, kakadu: { de: 'Kakadu', en: 'Kakadu' }, marabu: { de: 'Marabu', en: 'Marabu' },
    ultimo: { de: 'König ultimo', en: 'King ultimo' }, trull: { de: 'Trull', en: 'Trull' }, koenige: { de: 'Vier Könige', en: 'Four kings' },
    absolut: { de: 'Absolut', en: 'Absolut' }, valat: { de: 'Valat', en: 'Valat' }, spiel: { de: 'Spiel', en: 'game' },
  };
  /** Stufen beim Verdoppeln: Kontra, Re, Subkontra, Mordkontra. */
  const RAISES = [{ de: 'Kontra', en: 'Kontra' }, { de: 'Re', en: 'Re' }, { de: 'Subkontra', en: 'Subkontra' }, { de: 'Mordkontra', en: 'Mordkontra' }];

  const cap = (text) => text[0].toUpperCase() + text.slice(1);
  const gameName = (type) => ({ de: KINDS[type].de, en: cap(KINDS[type].en) });
  /** Name einer Karte im Satz: Die Trull hat eigene Namen. */
  const cardText = (card) => (card === PAGAT ? { de: 'Pagat', en: 'Pagat' } : card === MOND ? { de: 'Mond', en: 'Mond' } : card === SKUES ? { de: 'Sküs', en: 'Sküs' }
    : isT(card) ? { de: `Tarock ${tarock(card)}`, en: `tarock ${tarock(card)}` } : { de: `${SUIT_NAMES[card[0]].de}-${RANK_NAMES[card[1]].de}`, en: `${RANK_NAMES[card[1]].en.toLowerCase()} of ${SUIT_NAMES[card[0]].en.toLowerCase()}` });
  /** Drittel als „35 und 2 Blatt“. */
  const exact = (n) => { const w = Math.floor(n / 3); const r = n % 3; return { de: r ? `${w} und ${r} Blatt` : `${w}`, en: r ? `${w} and ${r} ${r === 1 ? 'card' : 'cards'}` : `${w}` }; };
  const round = (n) => Math.round(n / 3);

  /** Einstellungen, fertig ausgerechnet. */
  function readOptions(o) {
    const on = (id) => o[id] === true; const not = (id) => o[id] !== false;
    const set = ['grund', 'alle', 'eigene'].includes(o.spiele) ? o.spiele : 'ueblich'; const own = set === 'eigene'; const all = set === 'alle';
    const has = (id, usual) => (own ? o[id] !== false : all || (usual && set === 'ueblich'));
    const marabu = on('marabu');
    const menu = TYPES.filter((t) => {
      if (['rufer', 'trischaken', 'dreier'].includes(t)) return true;
      if (t === 'solodreier') return own ? not('solodreier') : true;
      if (t === 'bettler') return own ? not('bettler') : true;
      if (t === 'sechser') return has('sechser', false);
      if (t === 'solorufer') return has('solorufer', true);
      if (t === 'maraburufer') return marabu && has('vogerl', true);
      if (KINDS[t].bird) return has('vogerl', true);
      if (KINDS[t].plain) return has('farben', false);
      const base = t.replace('_offen', ''); if (!has(base, base !== 'zwiccolo')) return false;
      return !KINDS[t].open || has('offen', true);
    });
    const pick = (id, values, first) => (values.includes(o[id]) ? o[id] : first);
    const kaiser = pick('kaiserstich', ['ja', 'aus', 'praemie'], 'ja'); const radl = on('radl');
    return {
      menu, marabu, vorhand: pick('vorhand', ['wahl', 'rufer', 'trischaken'], 'wahl'), zweimal: on('zweimal'), halten: not('halten'), ausspiel: pick('ausspiel', ['vorhand', 'solist'], 'vorhand'),
      offenab: pick('offenab', ['stich', 'gleich'], 'stich'), aufgeben: not('aufgeben'), selbst: on('selbstrufen'), need: o.knapp === '1' ? 106 : 107,
      stichzwang: not('stichzwang'), pagatletzt: not('pagatletzt'), mitgehen: on('mitgehen'), talonstich: o.talonstich !== 'letzter', doppelt: not('vorhanddoppelt'), jungfer: pick('jungfer', ['aus', 'doppelt', 'allein'], 'aus'), buerger: on('buergermeister'),
      tarif: pick('tarif', Object.keys(RATES), 'ueblich'), kaiser, absolut: on('absolut'), mondfang: on('mondfang'), koenigsfang: on('koenigsfang'), still: not('still'),
      kontra: { aus: 0, kontra: 1, re: 2, sub: 3, mord: 4 }[o.kontra] ?? 3,
      radl, rsolo: radl && not('radlsolo'), rtri: radl && on('radltrischaken'), rvalat: radl && not('radlvalat'), rkaiser: radl && kaiser !== 'aus' && not('radlkaiser'), rkontra: radl && on('radlkontra'), letztes: on('letztesradl'),
    };
  }

  const kindOf = (state) => KINDS[state.game.type];
  const isLow = (state) => !!kindOf(state).low;
  const rate = (state, type) => { const b = KINDS[type].bird; return b ? 1 : RATES[state.opt.tarif][type]; };
  const birds = (state) => Object.keys(BIRDS).filter((b) => b !== 'marabu' || state.opt.marabu);
  /** Alle, die gerade allein ein Spiel mit wenigen Stichen versuchen: [{ seat, type, key }]. */
  const lows = (state) => (state.game.type === 'trischaken' || !isLow(state) ? [] : [{ seat: state.game.seat, type: state.game.type, key: 'spiel' }, ...state.also.map((x) => ({ ...x, key: `mit${x.seat}` }))]);

  /* ---------------------------------------------------------------- */
  /* Stiche                                                            */
  /* ---------------------------------------------------------------- */
  function winnerOf(state, trick) {
    const { plain } = kindOf(state); const lead = trick[0].card[0]; const trumps = !plain || lead === 'T';
    // Kaiserstich: Liegt die ganze Trull in einem Stich, gewinnt der Pagat.
    if (state.opt.kaiser !== 'aus' && trumps && TRULL.every((c) => trick.some((x) => x.card === c))) return trick.find((x) => x.card === PAGAT).seat;
    const strength = (card) => (isT(card) ? (trumps ? 50 + power(card) : -1) : card[0] === lead ? power(card) : -1);
    return trick[kit.trickWinner(trick.map((x) => x.card), strength)].seat;
  }

  /** Vögel, die der Sitz angesagt hat und noch nicht spielen soll. */
  const caged = (state, seat) => Object.keys(BIRDS).filter((b) => state.calls[b]?.seat === seat && state.winners.length < BIRDS[b].trick).map((b) => BIRDS[b].card);

  function playable(state, seat) {
    const hand = state.hands[seat]; const { trick } = state; const kind = kindOf(state); let list = hand;
    if (trick.length) {
      const lead = trick[0].card[0]; let own = hand.filter((c) => c[0] === lead); if (!own.length) own = hand.filter(isT); if (own.length) list = own;
    } else if (kind.plain) { const rest = hand.filter((c) => !isT(c)); if (rest.length) list = rest; }
    if (kind.low) {
      const wins = (c) => trick.length > 0 && winnerOf(state, trick.concat({ seat, card: c })) === seat;
      if (state.opt.pagatletzt && list.includes(PAGAT) && hand.filter(isT).length > 1 && !(trick.length && trick.some((x) => x.card === MOND) && trick.some((x) => x.card === SKUES) && wins(PAGAT))) list = list.filter((c) => c !== PAGAT);
      if (state.opt.stichzwang && trick.length) { const over = list.filter(wins); if (over.length) list = over; }
      return list;
    }
    const held = caged(state, seat); const free = held.length ? list.filter((c) => !held.includes(c)) : list;
    return free.length ? free : list;
  }

  /** Tarock von oben nach unten, dann die Farben möglichst abwechselnd rot und schwarz. */
  function sortHand(hand) {
    const by = (s) => hand.filter((c) => c[0] === s).sort((a, b) => power(b) - power(a));
    const red = ['H', 'D'].map(by).filter((l) => l.length); const black = ['S', 'C'].map(by).filter((l) => l.length);
    const [first, second] = black.length > red.length ? [black, red] : [red, black]; const out = by('T');
    for (let i = 0; i < 2; i++) { if (first[i]) out.push(...first[i]); if (second[i]) out.push(...second[i]); }
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Parteien                                                          */
  /* ---------------------------------------------------------------- */
  /** Karten, die der Spieler rufen darf: Könige, die er nicht hat. Hat er alle vier, eine Dame. */
  function callable(state, seat) {
    const hand = state.hands[seat]; if (state.opt.selbst) return SUITS.map((s) => `${s}K.0`);
    for (const r of 'KQNJ') { const list = SUITS.map((s) => `${s}${r}.0`).filter((c) => !hand.includes(c)); if (list.length) return list; }
    return SUITS.map((s) => `${s}K.0`);
  }
  const taken = (state) => { const h = state.game?.half; return h == null ? [] : h === 2 ? state.talon : state.talon.slice(h * 3, h * 3 + 3); };
  const left = (state) => { const h = state.game?.half; return h === 0 || h === 1 ? state.talon.slice(3 - h * 3, 6 - h * 3) : []; };
  /** Liegt der Talon noch verdeckt da? */
  const covered = (state) => !state.shown;
  /** Sitz mit dem gerufenen König, der Spieler selbst eingeschlossen. null: Er liegt im Talon bei den Gegnern oder im verdeckten Talon. */
  function holder(state) {
    const king = state.game?.king; if (!king) return null;
    const x = state.log.find((e) => e.card === king); if (x) return x.seat;
    return SEATS.find((s) => state.hands[s].includes(king)) ?? null;
  }
  const isDeclarer = (state, seat) => seat === state.game.seat || (!!state.game.king && holder(state) === seat);
  /** Der Spieler ist allein: kein gerufener König, oder der König lag im Talon oder bei ihm selbst. */
  const isAlone = (state) => { if (!state.game.king) return true; const h = holder(state); return h === null || h === state.game.seat; };

  /** Was der Sitz über die Parteien weiß: true Spielerpartei, false Gegner, null offen. -1 ist ein Zuschauer. */
  function knownSides(state, seat) {
    const g = state.game; if (!g || g.type === 'trischaken') return SEATS.map(() => null);
    if (isLow(state)) return SEATS.map((s) => lows(state).some((x) => x.seat === s));
    if (!g.king) return SEATS.map((s) => s === g.seat);
    if (state.phase === 'end') return SEATS.map((s) => isDeclarer(state, s));
    const out = SEATS.map((s) => (s === g.seat ? true : state.sides[s]));
    const played = state.log.find((e) => e.card === g.king); const open = !covered(state) && state.talon.includes(g.king);
    let mate = played ? played.seat : open ? g.seat : null;
    if (mate === null && seat >= 0 && state.hands[seat].includes(g.king)) mate = seat;
    if (mate === null && seat >= 0 && seat !== g.seat) out[seat] = false;
    if (mate === null) { const s = out.indexOf(true, out.indexOf(true) + 1); if (s >= 0) mate = s === g.seat ? out.indexOf(true) : s; }
    if (mate !== null) return SEATS.map((s) => s === g.seat || s === mate);
    // Zwei zeigen sich als Gegner: Dann ist der dritte der Partner, außer der König kann noch woanders sein.
    if (kindOf(state).talon && !state.opt.selbst && out.filter((x) => x === false).length === 2) return out.map((x) => x ?? true);
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Lizitieren                                                        */
  /* ---------------------------------------------------------------- */
  const place = (state, seat) => ((seat - state.first + 4) * state.step) % 4;      // Vorhand 0, dann in Spielrichtung
  /** Spiele, die ein Sitz jetzt nennen darf. */
  function offers(state, seat) {
    const free = state.phase === 'wahl'; const { high, opt } = state; const hand = state.hands[seat];
    return opt.menu.filter((t) => {
      const k = KINDS[t]; if (k.bird && !hand.includes(BIRDS[k.bird].card)) return false;
      if (free) {
        if (t === 'trischaken') return opt.vorhand !== 'rufer' && !state.again;
        return !(opt.vorhand === 'trischaken' && (t === 'rufer' || t === 'sechser'));
      }
      if (!k.rank) return false; if (!high) return true; const than = KINDS[high.type].rank;
      return k.rank > than || (opt.halten && k.rank === than && place(state, seat) < place(state, high.seat));
    });
  }
  function nextBid(state, ctx) {
    const on = SEATS.filter((s) => state.bids[s] !== 'weiter');
    if (on.length === 1) {
      if (state.high) { begin(state, state.high.type, state.high.seat, ctx); return; }
      state.phase = 'wahl'; state.turn = on[0]; return;
    }
    do state.turn = (state.turn + state.step) % 4; while (state.bids[state.turn] === 'weiter');
    if (state.high && !offers(state, state.turn).length) { state.bids[state.turn] = 'weiter'; nextBid(state, ctx); }   // Höher geht es nicht mehr
  }
  function begin(state, type, seat, ctx) {
    state.game = { type, seat: type === 'trischaken' ? null : seat, king: null, half: null }; state.choosing = false; state.turn = seat;
    ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: `${gameName(type).de}!`, en: `${gameName(type).en}!` } });
    const k = KINDS[type];
    if (k.mate) state.phase = 'ruf'; else if (k.talon) openTalon(state, ctx); else if (type === 'trischaken') startPlay(state);
    else if (k.low && state.opt.mitgehen) { state.phase = 'mit'; state.turn = (seat + state.step) % 4; } else startCalls(state);
  }
  function openTalon(state, ctx) {
    state.shown = true; ctx.emit({ type: 'flip' }); state.turn = state.game.seat;
    if (kindOf(state).talon === 6) take(state, 2); else state.phase = 'talon';
  }
  function take(state, half) { state.game.half = half; state.hands[state.game.seat].push(...taken(state)); state.phase = 'ablegen'; state.pick = []; }
  /** Spiele, mit denen man bei einem Piccolo oder Bettler mitgehen darf: gleich hoch oder niedriger, offen nur mit offen. */
  const alsoTypes = (state) => { const k = kindOf(state); return state.opt.menu.filter((t) => KINDS[t].aim !== undefined && !!KINDS[t].open === !!k.open && KINDS[t].rank <= k.rank); };

  /* ---------------------------------------------------------------- */
  /* Ablegen                                                           */
  /* ---------------------------------------------------------------- */
  /** Könige, Trull und der gerufene König bleiben. Tarock nur, wenn sonst nichts mehr da ist. */
  function layable(state) {
    const hand = state.hands[state.game.seat]; const n = kindOf(state).talon; const plain = hand.filter((c) => !isT(c) && c[1] !== 'K' && c !== state.game.king);
    return { n, plain, tarocks: plain.length < n ? hand.filter((c) => isT(c) && !TRULL.includes(c)) : [] };
  }
  const layReady = (state) => { const { n, plain } = layable(state); return state.pick.length === n && plain.filter((c) => state.pick.includes(c)).length === Math.min(n, plain.length); };

  /* ---------------------------------------------------------------- */
  /* Ansagen und Kontra                                                */
  /* ---------------------------------------------------------------- */
  function startCalls(state) {
    state.calls = { spiel: { seat: state.game.seat, side: true, level: 0 } }; const { bird } = kindOf(state);
    for (const x of state.also) state.calls[`mit${x.seat}`] = { seat: x.seat, side: true, level: 0 };
    if (bird) state.calls[bird] = { seat: state.game.seat, side: true, level: 0 };
    state.turn = state.game.seat; state.quiet = 0; state.said = false; state.spoke = false; state.choosing = false;
    if (isLow(state) && !state.opt.kontra) { startPlay(state); return; }
    state.phase = 'ansagen'; passOn(state);
  }
  /** Schluss ist, wenn nach der letzten Ansage alle anderen geschwiegen haben. Wer bei Piccolo und Bettler nichts sagen kann, wird nicht gefragt. */
  function passOn(state) {
    while (state.quiet < (state.said ? 3 : 4)) { if (!isLow(state) || raisable(state, state.turn).length) return; state.quiet += 1; state.turn = (state.turn + state.step) % 4; }
    startPlay(state);
  }
  /** Prämien, die der Sitz jetzt ansagen darf. */
  function announcable(state, seat) {
    if (isLow(state)) return []; const { calls, opt, game } = state; const hand = state.hands[seat]; const out = [];
    if (!kindOf(state).plain) for (const b of birds(state)) if (hand.includes(BIRDS[b].card)) out.push(b);
    if (game.king && game.king[1] === 'K' && hand.includes(game.king)) out.push('ultimo');
    out.push('trull', 'koenige'); if (opt.absolut) out.push('absolut'); out.push('valat');
    return out.filter((k) => !calls[k]);
  }
  /** Ansagen, die der Sitz verdoppeln darf: Kontra gegen die andere Partei, Re auf ein Kontra. */
  function raisable(state, seat) {
    const max = state.opt.kontra;
    return Object.keys(state.calls).filter((k) => {
      const c = state.calls[k]; if (c.level >= max) return false;
      const with_ = isLow(state) ? c.seat === seat : isDeclarer(state, seat) === c.side;
      return with_ === (c.level % 2 === 1);
    });
  }
  const callName = (state, key) => (key.startsWith('mit') ? gameName(state.also.find((x) => x.seat === Number(key[3])).type) : key === 'spiel' ? gameName(state.game.type) : CALLS[key]);
  /** Wer etwas ansagt, zeigt damit seine Partei. */
  const reveal = (state, seat) => { if (state.game.king && seat !== state.game.seat) state.sides[seat] = isDeclarer(state, seat); };

  function startPlay(state) {
    state.phase = 'play'; const k = kindOf(state);
    state.turn = state.opt.ausspiel === 'solist' && state.game.seat !== null && !k.mate ? state.game.seat : state.first; state.leader = state.turn;
  }
  /** Liegt das Blatt eines Sitzes offen? */
  const isOpen = (state, s) => state.phase === 'play' && (state.opt.offenab === 'gleich' || state.winners.length > 0) && lows(state).some((x) => x.seat === s && KINDS[x.type].open);

  /* ---------------------------------------------------------------- */
  /* Abrechnung                                                        */
  /* ---------------------------------------------------------------- */
  /** Drittelpunkte und Karten beider Seiten, Talon und Ablage eingerechnet. */
  function piles(state) {
    const own = []; const foe = []; const k = kindOf(state); const mine = SEATS.map((s) => isDeclarer(state, s));
    state.log.forEach((x, i) => { const w = state.winners[Math.floor(i / 4)]; if (w !== undefined) (mine[w] ? own : foe).push(x.card); });
    own.push(...state.laid); foe.push(...left(state));
    // Ein verdeckter Talon gehört den Gegnern. Lag der gerufene König darin, gehört er dem Spieler.
    if (!k.talon) (state.game.king && state.talon.includes(state.game.king) ? own : foe).push(...state.talon);
    return { own, foe };
  }
  /** Wie eine Prämie ausgegangen ist, ohne Rücksicht auf Ansagen: 1 für die Spielerpartei, -1 für die Gegner, 0 nichts. */
  function outcomes(state) {
    const { own, foe } = piles(state); const mine = SEATS.map((s) => isDeclarer(state, s)); const sign = (s) => (mine[s] ? 1 : -1); const out = {};
    const trickOf = (card) => { const i = state.log.findIndex((x) => x.card === card); return i < 0 ? null : { n: Math.floor(i / 4), by: state.log[i].seat, to: state.winners[Math.floor(i / 4)] }; };
    const all = (cards) => (cards.every((c) => own.includes(c)) ? 1 : cards.every((c) => foe.includes(c)) ? -1 : 0);
    out.trull = all(TRULL); out.koenige = all(SUITS.map((s) => `${s}K.0`));
    const o = sum(own, thirds); out.absolut = !state.opt.absolut ? 0 : o >= 135 ? 1 : 210 - o >= 135 ? -1 : 0;
    const won = state.winners.map((w) => mine[w]); out.valat = won.length === 12 && won.every(Boolean) ? 1 : won.length === 12 && !won.some(Boolean) ? -1 : 0;
    if (!kindOf(state).plain) for (const b of birds(state)) { const t = trickOf(BIRDS[b].card); out[b] = t && t.n === BIRDS[b].trick ? (t.to === t.by ? sign(t.by) : -sign(t.by)) : 0; }
    if (state.game.king?.[1] === 'K') {
      const t = trickOf(state.game.king); const last = t && t.n === 11; out.ultimo = last ? sign(t.to) : 0;
      if (state.opt.koenigsfang) out.koenigsfang = t && !last && !mine[t.to] ? -1 : 0;
    }
    const m = trickOf(MOND); if (state.opt.mondfang && m && mine[m.by] !== mine[m.to]) out.mondfang = sign(m.to);
    if (state.opt.kaiser === 'praemie' && state.kaiser !== null) out.kaiserstich = sign(state.kaiser);
    return { out, thirds: o };
  }
  const EXTRA = { koenigsfang: { de: 'Gerufener König gefangen', en: 'Called king captured' }, mondfang: { de: 'Mond gefangen', en: 'Mond captured' }, kaiserstich: { de: 'Kaiserstich', en: 'Emperor’s trick' } };
  const PRIZE = { trull: 1, koenige: 1, ultimo: 1, pagat: 1, uhu: 2, kakadu: 3, marabu: 4, absolut: 1, mondfang: 1, koenigsfang: 1, kaiserstich: 1 };
  const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);
  const levelText = (level, de = true) => (level ? `, ${de ? 'mit ' : 'with '}${RAISES[level - 1][de ? 'de' : 'en']}` : '');

  /** Punkte der Spielerpartei von jedem Gegner, dazu die Zeilen der Abrechnung. */
  function settle(state) {
    const { out, thirds: own } = outcomes(state); const { calls } = state; const type = state.game.type; const value = rate(state, type); const lines = []; let total = 0;
    const add = (n, de, en) => { total += n; lines.push({ label: { de, en }, value: signed(n) }); }; const name = gameName(type); const spiel = calls.spiel.level;
    const won = own >= state.opt.need; const call = calls.valat;
    if (call) {
      const made = out.valat === (call.side ? 1 : -1); const to = made === call.side ? 1 : -1;
      add(to * value * 8 * 2 ** (spiel + call.level), `${name.de}, Valat angesagt ${made ? 'und geschafft' : 'und verfehlt'}${levelText(Math.max(spiel, call.level))}`, `${name.en}, Valat announced ${made ? 'and made' : 'and missed'}${levelText(Math.max(spiel, call.level), false)}`);
    } else if (out.valat) add(out.valat * value * 4 * 2 ** spiel, `${name.de} mit Valat (alle Stiche)${levelText(spiel)}`, `${name.en} with Valat (every trick)${levelText(spiel, false)}`);
    else add((won ? 1 : -1) * value * 2 ** spiel, `${name.de} ${won ? 'gewonnen' : 'verloren'}${levelText(spiel)}`, `${name.en} ${won ? 'won' : 'lost'}${levelText(spiel, false)}`);
    for (const k of Object.keys(PRIZE)) {
      const c = calls[k]; const o = out[k] || 0; const text = CALLS[k] || EXTRA[k];
      if (c) { const made = o === (c.side ? 1 : -1); add((made === c.side ? 1 : -1) * PRIZE[k] * 2 * 2 ** c.level, `${text.de} angesagt${made ? '' : ', verfehlt'}${levelText(c.level)}`, `${text.en} announced${made ? '' : ', missed'}${levelText(c.level, false)}`); }
      else if (o && !out.valat && !call && (state.opt.still || EXTRA[k])) add(o * PRIZE[k], o > 0 ? text.de : `${text.de} (Gegner)`, o > 0 ? text.en : `${text.en} (opponents)`);
    }
    return { won, total, lines, own, out };
  }

  /** Radl: So viele Spiele zählen noch doppelt. */
  function carryOf(state, trigger) {
    const radl = state.opt.radl ? Math.max(0, state.radl - 1) + (trigger ? 4 : 0) : 0; const tri = state.game.type === 'trischaken';
    return radl || tri ? { radl, tri } : null;
  }
  const doubled = (state) => state.radl > 0 || state.last;
  const radlLine = { label: { de: 'Radl', en: 'Radl (double round)' }, value: '× 2' };

  function trischakenResult(state) {
    const foul = state.foul ?? null; const { opt } = state; const eyes = state.eyes; const most = Math.max(...eyes);
    const losers = foul !== null ? [foul] : SEATS.filter((s) => eyes[s] === most); const maids = foul !== null ? [] : SEATS.filter((s) => state.tricks[s] === 0 && !losers.includes(s));
    const lines = []; const value = rate(state, 'trischaken'); const points = [0, 0, 0, 0]; const alone = opt.jungfer === 'allein' && maids.length > 0;
    lines.push({ label: { de: 'Trischaken', en: 'Trischaken' }, value: String(value) });
    const to = alone ? maids : SEATS.filter((s) => !losers.includes(s)); let shown = 0;
    for (const l of losers) {
      let v = value;
      if (opt.doppelt && l === state.first) { v *= 2; lines.push({ label: { de: 'Die Vorhand zahlt doppelt', en: 'Forehand pays double' }, value: '× 2' }); }
      if (opt.jungfer === 'doppelt' && maids.length) { v *= 2; if (!shown) lines.push({ label: { de: 'Jungfer: jemand ohne Stich', en: 'Virgin: someone without a trick' }, value: '× 2' }); }
      if (opt.buerger && eyes[l] > 105 && foul === null) { v *= 2; lines.push({ label: { de: 'Bürgermeister: mehr als die Hälfte der Punkte', en: 'Mayor: more than half the points' }, value: '× 2' }); }
      if (doubled(state)) v *= 2; if (alone) v *= 2;
      shown = Math.max(shown, v * to.length); for (const w of to) { points[w] += v; points[l] -= v; }
    }
    if (alone) lines.push({ label: maids.length > 1 ? { de: 'Nur die Jungfern gewinnen, doppelt', en: 'Only the virgins win, at double rate' } : { de: 'Nur die Jungfer gewinnt, doppelt', en: 'Only the virgin wins, at double rate' }, value: '× 2' });
    if (!alone || to.length > 1) lines.push({ label: { de: losers.length > 1 ? 'Jeder Verlierer zahlt an die anderen' : 'Der Verlierer zahlt an alle', en: losers.length > 1 ? 'Each loser pays the others' : 'The loser pays everyone' }, value: `× ${to.length}` });
    if (doubled(state)) lines.push(radlLine);
    const many = losers.length > 1; const who = losers.map((s) => `{s${s}}`);
    return {
      points, winners: SEATS.filter((s) => points[s] > 0), title: foul !== null ? { de: 'Trischaken: falsche Karte', en: 'Trischaken: wrong card' } : many ? { de: `Trischaken: ${who.join(' und ')} verlieren`, en: `Trischaken: ${who.join(' and ')} lose` } : { de: `Trischaken: {s${losers[0]}} hat am meisten`, en: `Trischaken: {s${losers[0]}} has the most` },
      lines, total: `−${shown}`, ...(many ? {} : { totalSeat: losers[0] }), carry: carryOf(state, opt.rtri || kaiserRadl(state)),
      notes: foul !== null ? [] : [{ de: `Punkte: ${SEATS.map((s) => `{s${s}} ${exact(eyes[s]).de}`).join(', ')}.`, en: `Points: ${SEATS.map((s) => `{s${s}} ${exact(eyes[s]).en}`).join(', ')}.` }],
    };
  }
  const kaiserRadl = (state) => state.opt.rkaiser && state.kaiser !== null;

  /** Piccolo, Zwiccolo, Bettler: Jeder Spieler wird für sich gegen die drei anderen abgerechnet. */
  function lowResult(state) {
    const foul = state.foul ?? null; const points = [0, 0, 0, 0]; const lines = []; const list = lows(state); const wins = []; const two = doubled(state) ? 2 : 1;
    for (const x of list) {
      const level = state.calls[x.key]?.level || 0; const n = state.tricks[x.seat]; const won = foul === null ? n === KINDS[x.type].aim : foul !== x.seat; const v = rate(state, x.type) * 2 ** level * two * (won ? 1 : -1);
      wins.push(won); for (const s of SEATS) points[s] += s === x.seat ? 3 * v : -v; const name = gameName(x.type); const who = list.length > 1 ? `{s${x.seat}}: ` : '';
      lines.push({ label: { de: `${who}${name.de} ${won ? 'gewonnen' : 'verloren'}${levelText(level)}`, en: `${who}${name.en} ${won ? 'won' : 'lost'}${levelText(level, false)}` }, value: signed(v / two) });
    }
    if (doubled(state)) lines.push(radlLine); lines.push({ label: wins[0] ? { de: 'Drei Gegner zahlen', en: 'Three opponents pay' } : { de: 'An drei Gegner', en: 'To three opponents' }, value: '× 3' });
    const { type, seat } = state.game; const n = state.tricks[seat]; const name = gameName(type); const many = list.length > 1; const feats = SEATS.map((s) => (foul === null && list.some((x, i) => x.seat === s && wins[i]) ? ['wenig'] : []));
    const end = { de: `${n === 0 ? 'ohne Stich' : n === 1 ? 'mit einem Stich' : `mit ${n} Stichen`}`, en: `${n === 0 ? 'without a trick' : n === 1 ? 'with one trick' : `with ${n} tricks`}` };
    return {
      points, winners: many ? SEATS.filter((s) => points[s] > 0) : SEATS.filter((s) => (s === seat) === wins[0]),
      title: many ? { de: `${list.length} Spieler mit wenig Stichen`, en: `${list.length} players going low` } : { de: `${name.de} ${wins[0] ? 'gewonnen' : 'verloren'}${foul === null ? ` ${end.de}` : ''}`, en: `${name.en} ${wins[0] ? 'won' : 'lost'}${foul === null ? ` ${end.en}` : ''}` },
      lines, ...(feats.some((f) => f.length) ? { feats } : {}), total: many ? null : signed(points[seat]), ...(many ? {} : { totalSeat: seat }), carry: carryOf(state, kaiserRadl(state) || wonKontra(state, wins[0])),
    };
  }
  const wonKontra = (state, won) => state.opt.rkontra && !won && state.calls.spiel?.level > 0;

  function normalResult(state) {
    const g = state.game; const foul = state.foul ?? null; const alone = isAlone(state); const mine = SEATS.map((s) => isDeclarer(state, s)); const name = gameName(g.type); const kind = kindOf(state);
    let r;
    if (foul !== null) { const won = !mine[foul]; const v = rate(state, g.type) * 2 ** state.calls.spiel.level * (won ? 1 : -1); r = { won, total: v, own: null, out: {}, lines: [{ label: { de: `${name.de} ${won ? 'gewonnen' : 'verloren'} durch eine falsche Karte`, en: `${name.en} ${won ? 'won' : 'lost'} through a wrong card` }, value: signed(v) }] }; }
    else if (state.phase === 'end' && state.gave) { const v = -rate(state, g.type); r = { won: false, total: v, own: null, out: {}, lines: [{ label: { de: `${name.de} aufgegeben`, en: `${name.en} conceded` }, value: signed(v) }] }; if (kind.bird) { const b = PRIZE[kind.bird] * 2; r.total -= b; r.lines.push({ label: { de: `${CALLS[kind.bird].de} angesagt`, en: `${CALLS[kind.bird].en} announced` }, value: signed(-b) }); } } else r = settle(state);
    const lines = r.lines.slice(); let total = r.total;
    if (doubled(state)) { total *= 2; lines.push(radlLine); }
    if (alone) lines.push({ label: { de: 'Allein gegen drei', en: 'Alone against three' }, value: '× 3' });
    const points = SEATS.map((s) => (mine[s] ? (alone ? 3 : 1) : -1) * total); const up = total ? total > 0 : r.won; const n = r.own === null ? 0 : round(r.own);
    const party = (side) => SEATS.filter((s) => mine[s] === side).sort((a, b) => (b === g.seat) - (a === g.seat)).map((s) => `{s${s}}`).join(', ');
    const notes = []; if (!alone) notes.push({ de: `Spieler und Partner: ${party(true)}. Gegner: ${party(false)}.`, en: `Declarer and partner: ${party(true)}. Opponents: ${party(false)}.` });
    else if (g.king) notes.push(state.talon.includes(g.king) ? { de: 'Der gerufene König lag im Talon. Deshalb spielte {s0} allein.'.replace('{s0}', `{s${g.seat}}`), en: `The called king was in the talon, so {s${g.seat}} played alone.` } : { de: `{s${g.seat}} hatte den gerufenen König selbst.`, en: `{s${g.seat}} held the called king.` });
    if (r.own !== null) notes.push({ de: `Genau gezählt: ${exact(r.own).de} zu ${exact(210 - r.own).de}. Zum Gewinnen braucht man ${exact(state.opt.need).de}.`, en: `Exact count: ${exact(r.own).en} to ${exact(210 - r.own).en}. Winning takes ${exact(state.opt.need).en}.` });
    const tally = r.own === null ? '' : ` ${n}`;
    const title = state.gave ? { de: `${name.de} aufgegeben`, en: `${name.en} conceded` } : { de: `${name.de} ${r.won ? 'gewonnen' : 'verloren'}${tally ? ` mit${tally} zu ${70 - n}` : ''}`, en: `${name.en} ${r.won ? 'won' : 'lost'}${tally ? `,${tally} to ${70 - n}` : ''}` };
    const big = state.opt.rsolo && (g.type === 'solodreier' || g.type === 'farbensolo'); const valat = state.opt.rvalat && (r.out.valat || state.calls?.valat);
    const out = { points, winners: SEATS.filter((s) => mine[s] === up), title, lines, notes, total: signed(alone ? 3 * total : total), carry: carryOf(state, big || !!valat || kaiserRadl(state) || (!state.gave && wonKontra(state, r.won))) };
    if (alone) out.totalSeat = g.seat;
    if (foul === null && !state.gave) {   // besondere Erfolge (paket.json, feats)
      const last = r.out.pagat && state.winners[11]; const feats = SEATS.map((s) => [r.won && kind.mate && mine[s] && 'rufer', r.out.pagat && last === s && state.log.find((x) => x.card === PAGAT).seat === s && 'pagat', r.won && !kind.mate && !kind.talon && s === g.seat && 'solo', r.out.trull === (mine[s] ? 1 : -1) && 'trull'].filter(Boolean));
      if (feats.some((f) => f.length)) out.feats = feats;
    }
    return out;
  }

  /** Unabhängige Kopie. Schneller als clone(); Einträge im Verlauf ändern sich nie. */
  const copy = (state) => ({
    ...state, hands: state.hands.map((h) => h.slice()), talon: state.talon.slice(), bids: state.bids.slice(), high: state.high && { ...state.high }, holds: { ...state.holds }, game: state.game && { ...state.game }, also: state.also.slice(), raises: state.raises.slice(), pick: state.pick.slice(), laid: state.laid.slice(),
    calls: Object.fromEntries(Object.entries(state.calls).map(([k, c]) => [k, { ...c }])), sides: state.sides.slice(), trick: state.trick.slice(), log: state.log.slice(), winners: state.winners.slice(), eyes: state.eyes.slice(), tricks: state.tricks.slice(),
  });

  /* ---------------------------------------------------------------- */
  /* Was ein Sitz weiß                                                  */
  /* ---------------------------------------------------------------- */
  /**
   * Verdeckte Karten und wo sie liegen können. Orte: Sitz 0 bis 3, 4 = Ablage des Spielers, 5 = verdeckter Talon.
   * Beachtet nicht bediente Farben, Stichzwang, offen genommene Talonkarten, den gerufenen König, Ansagen und angesagte Vögel.
   */
  function where(state, seat) {
    const g = state.game; const pool = []; const room = [0, 0, 0, 0, 0, 0]; const laidOpen = state.laid.filter(isT);
    const seen = (s) => s === seat || (g && isOpen(state, s));
    for (const s of SEATS) if (!seen(s)) { pool.push(...state.hands[s]); room[s] = state.hands[s].length; }
    const hidesLaid = g && seat !== g.seat; if (hidesLaid) { const l = state.laid.filter((c) => !isT(c)); pool.push(...l); room[4] = l.length; }
    const talon = covered(state) ? (g?.type === 'trischaken' ? state.talon.slice(state.given) : state.talon) : []; pool.push(...talon); room[5] = talon.length;
    // Wie hoch eine Karte je Gruppe noch sein kann (-1: nichts mehr davon)
    const most = SEATS.map(() => ({ T: 99, C: 99, S: 99, H: 99, D: 99 }));
    if (g) {
      const { plain } = kindOf(state); const low = isLow(state);
      for (let i = 0; i < state.log.length; i += 4) {
        const t = state.log.slice(i, i + 4); const lead = t[0].card[0];
        if (plain && lead === 'T') for (const s of SUITS) most[t[0].seat][s] = -1;
        for (let k = 0; k < t.length; k++) {
          const { seat: s, card } = t[k]; const m = most[s]; const c = card[0];
          if (k && c !== lead) { m[lead] = -1; if (c !== 'T') m.T = -1; }
          if (!low) continue;
          // Stichzwang: Wer drunter bleibt, hatte nichts Höheres.
          const before = t.slice(0, k); const has = (c2) => before.some((x) => x.card === c2);
          // Liegen Mond und Pagat, muss niemand den Sküs dazulegen: Den Stich bekäme der Pagat.
          if (state.opt.stichzwang && k && !(state.opt.kaiser !== 'aus' && has(PAGAT) && has(MOND)) && (c === 'T' || (c === lead && !before.some((x) => isT(x.card)))) && winnerOf(state, t.slice(0, k + 1)) !== s) m[c] = Math.min(m[c], Math.max(-1, ...before.filter((x) => x.card[0] === c).map((x) => power(x.card))));
          if (state.opt.pagatletzt && card === PAGAT && !(has(MOND) && has(SKUES))) m.T = -1;
        }
      }
    }
    const got = g ? new Set(taken(state)) : new Set(); const king = g?.king; const sides = g ? knownSides(state, -1) : null; const noMate = king && king[1] !== 'K';
    let owner = null; if (king && !state.log.some((x) => x.card === king)) { const list = SEATS.filter((s) => s !== g.seat && sides[s] === true); if (list.length === 1) [owner] = list; }
    const allowed = (card, at) => {
      const by = state.holds[card]; if (by !== undefined) return at === by;
      if (g && !covered(state) && got.has(card)) return at === g.seat || (at === 4 && !isT(card) && card[1] !== 'K' && card !== king);
      if (card === king) { if (owner !== null) return at === owner; if (at === 4) return false; if (at === g.seat) return state.opt.selbst; if (at < 4 && sides[at] === false) return false; }
      else if (noMate && card[1] === 'K') return at === g.seat;      // Wer eine Dame ruft, hat alle vier Könige
      if (at === 4) return !isT(card) && card[1] !== 'K';
      if (at === 5) return true;
      if (g && at === g.seat && laidOpen.length && !isT(card) && card[1] !== 'K' && card !== king) return false;   // Tarock legt nur ab, wer nichts anderes mehr hat
      return power(card) <= most[at][card[0]];
    };
    const places = [0, 1, 2, 3, 4, 5].filter((p) => room[p] > 0);
    return { pool, room, may: new Map(pool.map((c) => [c, places.filter((p) => allowed(c, p))])) };
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  const suitText = (s) => (s === 'T' ? { de: 'Tarock', en: 'tarock' } : { de: SUIT_NAMES[s].de, en: SUIT_NAMES[s].en.toLowerCase() });
  const count = (hand) => hand.filter(isT).length;

  function makePrompt(state, seat) {
    const { phase, trick } = state; const active = [state.turn].flat(); const me = seat >= 0 && active.includes(seat); const who = `{s${state.turn}}`;
    if (phase === 'lizit') {
      if (!me) return { de: `${who} überlegt …`, en: `${who} is thinking …` };
      if (state.choosing) return { de: 'Welches Spiel bietest du?', en: 'Which contract do you bid?' };
      if (state.high) return { de: `Höher als ${KINDS[state.high.type].de} bieten?`, en: `Bid higher than ${KINDS[state.high.type].en}?` };
      return seat === state.first ? { de: 'Du bist Vorhand. Abwarten oder gleich bieten?', en: 'You are forehand. Wait, or bid at once?' } : { de: 'Willst du ein Spiel bieten?', en: 'Do you want to bid?' };
    }
    if (phase === 'wahl') return me ? state.choosing ? { de: 'Welches Spiel nimmst du?', en: 'Which contract do you take?' } : { de: 'Alle passen. Such dir ein Spiel aus', en: 'Everyone passed. Pick a contract' } : { de: `Alle passen. ${who} sucht ein Spiel aus`, en: `Everyone passed. ${who} picks a contract` };
    if (phase === 'ruf') return me ? { de: callable(state, seat)[0][1] === 'K' ? 'Welchen König rufst du?' : 'Du hast alle Könige. Welche Dame rufst du?', en: callable(state, seat)[0][1] === 'K' ? 'Which king do you call?' : 'You hold all the kings. Which queen do you call?' } : { de: `${who} ruft einen König …`, en: `${who} calls a king …` };
    if (phase === 'talon') return me ? { de: 'Nimm eine Hälfte vom Talon', en: 'Take one half of the talon' } : { de: `${who} nimmt eine Hälfte vom Talon`, en: `${who} takes one half of the talon` };
    if (phase === 'ablegen') { const { n } = layable(state); return me ? { de: `Leg ${n} Karten ab (${state.pick.length} von ${n})`, en: `Put ${n} cards away (${state.pick.length} of ${n})` } : { de: `${who} legt ${n} Karten ab`, en: `${who} puts ${n} cards away` }; }
    if (phase === 'mit') return me ? { de: 'Spielst du auch so ein Spiel?', en: 'Do you join with such a contract?' } : { de: `${who} überlegt …`, en: `${who} is thinking …` };
    if (phase === 'ansagen') return me ? (state.choosing ? { de: 'Was sagst du an?', en: 'What do you announce?' } : raisable(state, seat).length && !announcable(state, seat).length ? { de: 'Kontra geben oder weiter?', en: 'Double, or carry on?' } : { de: 'Willst du etwas ansagen?', en: 'Do you want to announce anything?' }) : { de: `${who} überlegt eine Ansage`, en: `${who} considers an announcement` };
    if (phase !== 'play') return { de: 'Die Runde ist vorbei', en: 'The deal is over' };
    if (trick.length === 4) { const w = winnerOf(state, trick); return w === seat ? { de: 'Der Stich gehört dir', en: 'You win the trick' } : { de: `{s${w}} gewinnt den Stich`, en: `{s${w}} wins the trick` }; }
    if (!me) return { de: `${who} ist dran`, en: `${who} to play` };
    if (!trick.length) return state.log.length ? { de: 'Du spielst aus', en: 'Your lead' } : { de: 'Du spielst als Erstes aus', en: 'You make the first lead' };
    const lead = trick[0].card[0]; const hand = state.hands[seat]; const s = suitText(lead); const must = playable(state, seat); const over = isLow(state) && state.opt.stichzwang && must.length && winnerOf(state, trick.concat({ seat, card: must[0] })) === seat;
    if (hand.some((c) => c[0] === lead)) return over ? { de: `Du bist dran: ${s.de}, und zwar höher`, en: `Your turn: a higher ${s.en}` } : { de: `Du bist dran: ${s.de} bedienen`, en: `Your turn: follow with ${lead === 'T' ? 'a tarock' : s.en}` };
    if (hand.some(isT)) return over && trick.some((x) => isT(x.card)) ? { de: 'Du bist dran: ein höheres Tarock', en: 'Your turn: a higher tarock' } : { de: `Du bist dran: Tarock, denn ${s.de} fehlt`, en: `Your turn: a tarock, as you have no ${s.en}` };
    return { de: 'Du bist dran: Wirf ab, was du willst', en: 'Your turn: discard anything' };
  }

  /** Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt. */
  function tip(state, seat) {
    const { phase, game, trick, opt } = state; const hand = state.hands[seat]; const n = count(hand);
    if (state.choosing && (phase === 'lizit' || phase === 'wahl')) {
      const has = (t) => opt.menu.includes(t);
      if (state.choosing === 'mate') return has('pagatrufer') ? { de: 'Solorufer: ohne Talon. Pagat-, Uhu- und Kakadurufer: Dein Tarock 1, 2 oder 3 muss den letzten, vorletzten oder drittletzten Stich holen.', en: 'Solorufer: without the talon. Pagat-, Uhu- and Kakadurufer: your tarock 1, 2 or 3 has to win the last, second-last or third-last trick.' } : { de: 'Solorufer: ein Rufer mit Partner, aber ohne den Talon.', en: 'Solorufer: a Rufer with a partner, but without the talon.' };
      if (state.choosing === 'solo') return { de: 'Dreier: allein gegen drei mit einer Hälfte vom Talon. Solodreier: ganz ohne Talon. Lohnt sich ab etwa acht Tarock.', en: 'Dreier: alone against three with one half of the talon. Solodreier: without the talon. Worth it from about eight tarocks.' };
      if (state.choosing === 'colour') return { de: 'Allein gegen drei, und Tarock sticht keine Farbe. Dafür brauchst du lange Farben mit König und Dame.', en: 'Alone against three, and tarocks do not beat the suits. You need long suits with king and queen.' };
      return { de: `Bettler: kein einziger Stich. Piccolo: genau einer.${has('zwiccolo') ? ' Zwiccolo: genau zwei.' : ''} Offen heißt, alle sehen dein Blatt.`, en: `Bettler: not a single trick. Piccolo: exactly one.${has('zwiccolo') ? ' Zwiccolo: exactly two.' : ''} Open means everyone sees your hand.` };
    }
    if (phase === 'lizit') {
      if (state.high) return { de: `Ein höheres Spiel lohnt sich nur mit einem starken Blatt. Du hast ${n} Tarock.`, en: `A higher contract is only worth it with a strong hand. You hold ${n} tarocks.` };
      if (seat === state.first) return { de: 'Passen danach alle, suchst du dir ein Spiel aus. Den einfachen Rufer darf nur die Vorhand spielen.', en: 'If everyone passes, you pick a contract. Only forehand may play the simple Rufer.' };
      return { de: `Du hast ${n} Tarock. Im Schnitt sind es fünf. Ohne besonderes Blatt sagst du weiter, dann wählt die Vorhand.`, en: `You hold ${n} tarocks. The average is five. Without a special hand you pass, and forehand picks.` };
    }
    if (phase === 'wahl') return { de: `Mit ${n} Tarock: Ab fünf ist ein Rufer meist gut. Mit wenigen Tarock und ohne Könige spielst du lieber Trischaken.`.replace(/^Mit 1 Tarock/, 'Mit einem Tarock'), en: `You hold ${n} tarocks. From five a Rufer is usually fine. With few tarocks and no kings, Trischaken is better.` };
    if (phase === 'ruf') return { de: 'Wer diesen König hat, wird heimlich dein Partner. Ruf eine Farbe, von der du wenige Karten hast.', en: 'Whoever holds this king secretly becomes your partner. Call a suit in which you hold few cards.' };
    if (phase === 'talon') {
      if (game.king && state.talon.includes(game.king)) return { de: 'Der gerufene König liegt im Talon. Jetzt hast du keinen Partner und spielst allein gegen drei.', en: 'The called king lies in the talon. You have no partner now and play alone against three.' };
      return { de: 'Tarock, Könige und Damen sind gut. Die andere Hälfte zählt für die Gegner.', en: 'Tarocks, kings and queens are good. The other half counts for the opponents.' };
    }
    if (phase === 'ablegen') return { de: 'Was du ablegst, zählt für dich. Mach dir eine Farbe ganz frei, dann kannst du dort mit Tarock stechen.', en: 'What you put away counts for you. Empty a whole suit, then you can trump it with a tarock.' };
    if (phase === 'mit') return { de: 'Jeder spielt dann für sich und wird einzeln abgerechnet.', en: 'Everyone then plays for themselves and is settled separately.' };
    if (phase === 'ansagen') {
      if (isLow(state)) return { de: 'Kontra verdoppelt den Wert. Sag es nur, wenn du sicher bist, dass das Spiel scheitert.', en: 'Kontra doubles the value. Only say it if you are sure the contract will fail.' };
      if (state.choosing) return { de: 'Pagat, Uhu und Kakadu: Tarock 1, 2 und 3 gewinnen den letzten, vorletzten und drittletzten Stich. Angesagtes zählt doppelt, auch wenn es schiefgeht.', en: 'Pagat, Uhu and Kakadu: tarock 1, 2 and 3 win the last, second-last and third-last trick. Announcements count double, even when they fail.' };
      return { de: 'Du musst nichts sagen. Die meisten Prämien zählen auch ohne Ansage, dann einfach.', en: 'You need not say anything. Most bonuses also count unannounced, at the single rate.' };
    }
    if (phase !== 'play') return null;
    const low = isLow(state); const sides = knownSides(state, seat);
    if (game.type === 'trischaken') return trick.length ? { de: 'Wer am meisten Punkte bekommt, verliert. Hohe Karten wirfst du in Stiche, die andere gewinnen.', en: 'Whoever takes the most points loses. Throw high cards into tricks that others win.' } : { de: 'Spiel etwas Kleines aus. Den Stich soll jemand anders bekommen.', en: 'Lead something small. Someone else should win the trick.' };
    if (low) { const x = lows(state).find((y) => y.seat === seat); if (x) { const { aim } = KINDS[x.type]; return aim === 0 ? { de: 'Du darfst keinen einzigen Stich bekommen. Werde hohe Karten los, solange sie nicht stechen.', en: 'You must not win a single trick. Get rid of high cards while they do not win.' } : { de: `Du brauchst genau ${aim === 1 ? 'einen Stich' : 'zwei Stiche'}, nicht mehr und nicht weniger.`, en: `You need exactly ${aim === 1 ? 'one trick' : 'two tricks'}, no more and no less.` }; } return { de: 'Bleib möglichst klein, damit der Spieler zu viele Stiche bekommt.', en: 'Stay as low as you can, so that the declarer wins too many tricks.' }; }
    if (!trick.length) {
      if (kindOf(state).plain) return { de: 'Im Farbenspiel sticht Tarock keine Farbe. Ausspielen darfst du es erst, wenn du nichts anderes mehr hast.', en: 'In a colour game tarocks do not beat the suits. You may lead them only when you have nothing else.' };
      if (sides[seat]) return n ? { de: 'Als Spielerpartei spielst du oft Tarock aus. So können die Gegner deine Könige später nicht stechen.', en: 'On the declaring side you often lead tarocks, so the opponents cannot trump your kings later.' } : { de: 'Ohne Tarock spielst du am besten deine hohen Farbkarten aus.', en: 'Without tarocks, lead your high suit cards.' };
      return { de: 'Als Gegner spielst du lieber Farben aus. Mit der gerufenen Farbe suchst du den König.', en: 'As an opponent, lead plain suits. The called suit makes the king show up.' };
    }
    const lead = trick[0].card[0];
    if (hand.some((c) => c[0] === lead)) return lead === 'T' ? { de: 'Das höchste Tarock gewinnt. Ganz oben stehen Sküs, Mond (21) und 20.', en: 'The highest tarock wins. At the top are the Sküs, the Mond (21) and 20.' } : { de: 'Bedienen heißt: dieselbe Farbe legen. König, Dame, Reiter, Bube stehen über den Zahlen.', en: 'You must follow suit. King, queen, knight and jack rank above the numbers.' };
    if (n) return { de: 'Wer die Farbe nicht hat, muss Tarock spielen. Jedes Tarock schlägt jede Farbkarte.', en: 'If you cannot follow suit you must play a tarock. Any tarock beats any suit card.' };
    return { de: 'Gehört der Stich deiner Seite, gib viele Punkte. Gehört er den anderen, gib etwas Leeres.', en: 'If your side owns the trick, give plenty of points. If not, give something empty.' };
  }

  /** Warum eine Handkarte gerade nicht geht. */
  function reasons(state, seat) {
    const out = {}; const hand = state.hands[seat];
    if (state.phase === 'ablegen' && seat === state.game.seat) {
      const { plain, tarocks } = layable(state);
      for (const c of hand) { if (plain.includes(c) || tarocks.includes(c)) continue; out[c] = c[1] === 'K' && !isT(c) ? { de: 'Könige darf man nicht ablegen', en: 'Kings may not be put away' } : TRULL.includes(c) ? { de: 'Sküs, Mond und Pagat darf man nicht ablegen', en: 'The Sküs, the Mond and the Pagat may not be put away' } : isT(c) ? { de: 'Tarock darf man nur ablegen, wenn man keine Farbkarten mehr hat', en: 'Tarocks may only be put away when you have no suit cards left' } : { de: 'Die gerufene Karte musst du behalten', en: 'You have to keep the called card' }; }
      return out;
    }
    if (state.phase !== 'play' || state.trick.length === 4 || state.turn !== seat) return out;
    const { trick, opt } = state; const may = playable(state, seat); const low = isLow(state); const held = low ? [] : caged(state, seat); const lead = trick[0]?.card[0]; const has = lead && hand.some((c) => c[0] === lead);
    for (const c of hand) {
      if (may.includes(c)) continue;
      if (!trick.length) out[c] = c === PAGAT && low ? { de: 'Der Pagat darf hier erst als letztes Tarock fallen', en: 'Here the Pagat may only be your last tarock' } : held.includes(c) ? cage(c) : { de: 'Im Farbenspiel darfst du Tarock erst ausspielen, wenn du nichts anderes mehr hast', en: 'In a colour game you may lead tarocks only when you have nothing else' };
      else if (has && c[0] !== lead) out[c] = lead === 'T' ? { de: 'Tarock liegt, also musst du Tarock spielen', en: 'A tarock was led, so you must play one' } : { de: `Du musst ${suitText(lead).de} bedienen`, en: `You must follow with ${suitText(lead).en}` };
      else if (!has && !isT(c)) out[c] = { de: `Ohne ${suitText(lead).de} musst du Tarock spielen`, en: `Without ${suitText(lead).en} you must play a tarock` };
      else if (held.includes(c)) out[c] = cage(c);
      else if (low && c === PAGAT && opt.pagatletzt && hand.filter(isT).length > 1) out[c] = { de: 'Der Pagat darf hier erst als letztes Tarock fallen', en: 'Here the Pagat may only be your last tarock' };
      else out[c] = { de: 'Stichzwang: Du musst höher spielen, wenn du kannst', en: 'You must beat the trick if you can' };
    }
    return out;
  }
  const cage = (c) => { const n = tarock(c); const at = ['letzten', 'vorletzten', 'drittletzten', 'viertletzten'][n - 1]; const en = ['the last trick', 'the second-last trick', 'the third-last trick', 'the fourth-last trick'][n - 1]; return { de: `Angesagt: Behalte diese Karte bis zum ${at} Stich`, en: `Announced: keep this card until ${en}` }; };

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, arg] = actionId.split(/:(.*)/); const hand = state.hands[seat]; const { trick, game } = state;
    if (verb === 'weiter') return state.phase === 'ansagen' ? { de: 'mehr anzusagen wäre zu riskant', en: 'announcing more would be too risky' } : { de: 'dein Blatt ist dafür zu schwach', en: 'your hand is too weak for that' };
    if (verb === 'zurueck') return state.phase === 'ansagen' ? { de: 'nichts davon ist sicher genug', en: 'none of these is safe enough' } : { de: 'davon passt nichts zu deinem Blatt', en: 'none of these suits your hand' };
    if (verb === 'vorhand') return { de: 'so kannst du später immer noch wählen', en: 'you can still choose later' };
    if (verb === 'art') return arg === 'low' ? { de: 'dein Blatt ist klein genug', en: 'your hand is low enough' } : { de: 'dein Blatt ist gut genug', en: 'your hand is good enough' };
    if (verb === 'spiel') return KINDS[arg].low ? { de: 'du hast wenig, das stechen kann', en: 'you hold little that can win tricks' } : KINDS[arg].mate ? { de: 'mit einem Partner reicht dein Blatt', en: 'with a partner your hand is good enough' } : { de: 'deine Tarock sind stark genug für dich allein', en: 'your tarocks are strong enough on your own' };
    if (verb === 'ruf') { const n = hand.filter((c) => c[0] === arg[0]).length; return n ? { de: 'von dieser Farbe hast du am wenigsten zu verlieren', en: 'you have the least to lose in this suit' } : { de: 'diese Farbe hast du gar nicht', en: 'you do not hold this suit at all' }; }
    if (verb === 'haelfte') return { de: 'diese Hälfte passt besser zu deinem Blatt', en: 'this half suits your hand better' };
    if (verb === 'aufgeben') return { de: 'allein gegen drei verlierst du hier mehr', en: 'alone against three you would lose more' };
    if (verb === 'leg') return state.pick.includes(arg) ? { de: 'eine andere Karte ist besser zum Ablegen', en: 'another card is better to put away' } : thirds(arg) > 1 ? { de: 'so sind ihre Punkte sicher', en: 'this makes its points safe' } : { de: 'so wird deine Hand kürzer in dieser Farbe', en: 'this shortens your hand in that suit' };
    if (verb === 'ablegen') return { de: 'die Auswahl passt', en: 'the selection is fine' };
    if (verb === 'mehr' || verb === 'ansage') return { de: 'das klappt wahrscheinlich und zählt dann doppelt', en: 'this will probably work and then counts double' };
    if (verb === 'kontra') return { de: 'du stehst gut, das zählt dann doppelt', en: 'you are doing well, and this doubles the value' };
    if (verb === 'mit') return { de: 'dein Blatt ist klein genug', en: 'your hand is low enough' }; if (verb === 'nein') return { de: 'dein Blatt sticht zu leicht', en: 'your hand wins tricks too easily' };
    if (verb !== 'karte') return null;
    const legal = playable(state, seat); if (legal.length === 1) return { de: 'etwas anderes darfst du nicht spielen', en: 'it is the only card you may play' };
    const low = isLow(state); const wins = trick.length > 0 && winnerOf(state, trick.concat({ seat, card: arg })) === seat; const last = trick.length === 3; const rich = thirds(arg) >= 7;
    if (low) {
      const goal = lows(state).find((x) => x.seat === seat);
      if (!trick.length) return goal || game.type === 'trischaken' ? { de: 'damit gewinnst du den Stich wahrscheinlich nicht', en: 'this probably does not win you the trick' } : { de: 'so kann der Spieler schwer drunter bleiben', en: 'this makes it hard for the declarer to stay low' };
      return wins ? { de: 'hier kostet dich der Stich am wenigsten', en: 'winning this trick costs you least' } : rich ? { de: 'so wirst du eine gefährliche Karte los', en: 'this gets rid of a dangerous card' } : { de: 'den Stich überlässt du anderen', en: 'you leave the trick to others' };
    }
    const sides = knownSides(state, seat);
    if (!trick.length) {
      if (isT(arg)) return sides[seat] ? { de: 'so ziehst du den Gegnern Tarock', en: 'this draws the opponents’ tarocks' } : { de: 'damit gibst du den Stich ab oder nimmst Tarock heraus', en: 'this gives up the lead or draws tarocks' };
      if (game.king && arg[0] === game.king[0] && !state.log.some((x) => x.card === game.king)) return arg === game.king ? { de: 'so weiß dein Partner, dass ihr zusammengehört', en: 'this tells your partner that you belong together' } : { de: 'so kommt der gerufene König heraus', en: 'this brings out the called king' };
      return arg[1] === 'K' ? { de: 'früh wird ein König selten gestochen', en: 'early on a king is rarely trumped' } : rich ? { de: 'diese Farbe ist günstig für dich', en: 'this suit is good for you' } : { de: 'das kostet dich nichts', en: 'this costs you nothing' };
    }
    const now = winnerOf(state, trick); const pot = sum(trick, (x) => thirds(x.card)) + thirds(arg);
    if (wins) return sides[now] === sides[seat] && sides[now] !== null ? { de: 'so bleibt der Stich sicher bei euch', en: 'this keeps the trick safely on your side' } : last || pot >= 18 ? { de: `das holt ${round(pot)} Punkte`, en: `this wins ${round(pot)} points` } : { de: 'so kommst du ans Ausspielen', en: 'this gives you the lead' };
    if (sides[now] === sides[seat] && sides[now] !== null) return rich ? { de: 'der Stich gehört deiner Seite, also gib Punkte hinein', en: 'your side owns the trick, so add points' } : { de: 'der Stich gehört schon deiner Seite', en: 'the trick already belongs to your side' };
    return rich ? { de: 'höhere Karten hebst du dir auf', en: 'you save your higher cards' } : { de: 'den Stich bekommst du nicht, also gib wenig', en: 'you will not get this trick, so give little' };
  }

  /* ---------------------------------------------------------------- */
  /* Knöpfe                                                            */
  /* ---------------------------------------------------------------- */
  const ARTS = { mate: { de: 'Mit Partner …', en: 'With a partner …' }, solo: { de: 'Allein …', en: 'Alone …' }, low: { de: 'Wenig Stiche …', en: 'Few tricks …' }, colour: { de: 'Farbenspiel …', en: 'Colour game …' } };
  const groupOf = (t) => { const k = KINDS[t]; return k.mate ? 'mate' : k.low ? 'low' : k.plain ? 'colour' : 'solo'; };
  const gameButton = (t, tone = 'blue') => ({ id: `spiel:${t}`, label: gameName(t), tone });
  /** Erst die Art des Spiels, dann das Spiel selbst: Sonst stünden bis zu achtzehn Knöpfe auf dem Tisch. */
  const artButtons = (list) => Object.keys(ARTS).filter((g) => list.some((t) => groupOf(t) === g)).map((g) => ({ id: `art:${g}`, label: ARTS[g], tone: 'blue' }));

  return {
    groupOf, settle, outcomes, playable, winnerOf, where, knownSides, isDeclarer, isAlone, thirds, offers, layable, callable, announcable, readOptions, KINDS, RATES, BIRDS, PRIZE, rate, explain,

    setup(ctx) {
      const opt = readOptions(ctx.options); const step = ctx.options.richtung === 'mit' ? 1 : 3;     // Tarock läuft gegen den Uhrzeigersinn
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng); const carry = ctx.carry || {}; const first = (ctx.dealer + step) % 4;
      ctx.emit({ type: 'deal' });
      return {
        opt, step, dealer: ctx.dealer, first, phase: 'lizit', turn: first, hands: SEATS.map((s) => cards.slice(6 + s * 12, 18 + s * 12)), talon: cards.slice(0, 6), shown: false, given: 0,
        bids: [null, null, null, null], high: null, holds: {}, choosing: false, again: opt.zweimal && !!carry.tri, game: null, also: [], pick: [], laid: [], calls: {}, raises: [], sides: [null, null, null, null], quiet: 0, said: false, spoke: false, gave: false,
        leader: first, trick: [], log: [], winners: [], eyes: [0, 0, 0, 0], tricks: [0, 0, 0, 0], kaiser: null, foul: null, radl: opt.radl ? carry.radl || 0 : 0, last: opt.letztes && ctx.rounds >= 8 && ctx.rounds - ctx.round < 4,
      };
    },

    turn(state) { return state.phase === 'end' || (state.phase === 'play' && state.trick.length === 4) ? null : state.turn; },
    auto(state) { return state.phase === 'play' && state.trick.length === 4 ? { id: 'einsammeln', delay: 1300 } : null; },

    legal(state, seat) {
      const { phase } = state; if (phase === 'end' || seat !== state.turn || (phase === 'play' && state.trick.length === 4)) return []; const back = { id: 'zurueck', label: { de: 'Zurück', en: 'Back' }, tone: 'muted' };
      if (phase === 'lizit') {
        const list = offers(state, seat);
        if (state.choosing) return [...list.filter((t) => groupOf(t) === state.choosing).map((t) => gameButton(t)), back];
        return [seat === state.first && !state.bids[seat] ? { id: 'vorhand', label: { de: 'Abwarten', en: 'Wait' }, tone: 'gold', pace: 0.7 } : { id: 'weiter', label: { de: 'Weiter', en: 'Pass' }, tone: 'gold', pace: 0.7 }, ...artButtons(list)];
      }
      if (phase === 'wahl') {
        const list = offers(state, seat); const more = list.filter((t) => KINDS[t].rank);
        return state.choosing ? [...more.filter((t) => groupOf(t) === state.choosing).map((t) => gameButton(t)), back] : [...list.filter((t) => !KINDS[t].rank).map((t, i) => gameButton(t, i ? 'green' : 'gold')), ...artButtons(more)];
      }
      if (phase === 'ruf') return callable(state, seat).map((c) => ({ id: `ruf:${c}`, label: { de: cardText(c).de, en: cap(cardText(c).en) }, icon: c[0], tone: 'blue', order: SUITS.indexOf(c[0]) }));
      if (phase === 'talon') {
        const out = [0, 1].map((h) => ({ id: `haelfte:${h}`, zone: `talon${h}`, label: h ? { de: 'Rechte Hälfte', en: 'Right half' } : { de: 'Linke Hälfte', en: 'Left half' }, tone: 'gold', pace: 3 }));
        if (state.opt.aufgeben && state.game.king && state.talon.includes(state.game.king)) out.push({ id: 'aufgeben', label: { de: 'Aufgeben', en: 'Concede' }, tone: 'red', pace: 3, confirm: { de: 'Das Spiel zählt dann als verloren, du zahlst an alle drei.', en: 'The contract then counts as lost and you pay all three.' } });
        return out;
      }
      if (phase === 'ablegen') {
        const { n, plain, tarocks } = layable(state); const { pick } = state; const all = plain.every((c) => pick.includes(c)); const open = pick.length < n;
        const out = sortHand([...plain, ...tarocks.filter((c) => all || pick.includes(c))]).filter((c) => open || pick.includes(c)).map((c) => ({ id: `leg:${c}`, card: c, selected: pick.includes(c) }));
        if (layReady(state)) out.push({ id: 'ablegen', label: { de: 'Ablegen', en: 'Put away' }, tone: 'gold' });
        return out;
      }
      if (phase === 'mit') return [{ id: 'nein', label: { de: 'Nein', en: 'No' }, tone: 'muted', pace: 0.7 }, ...alsoTypes(state).map((t) => ({ id: `mit:${t}`, label: { de: `Auch ${gameName(t).de}`, en: `${gameName(t).en} too` }, tone: 'gold' }))];
      if (phase === 'ansagen') {
        const list = announcable(state, seat);
        if (state.choosing) return [...list.map((k) => ({ id: `ansage:${k}`, label: CALLS[k], tone: k === 'valat' ? 'red' : 'blue', pace: 1.4 })), back];
        const out = [{ id: 'weiter', label: state.spoke ? { de: 'Fertig', en: 'Done' } : { de: 'Weiter', en: 'Carry on' }, tone: state.spoke ? 'gold' : 'muted', pace: 0.4 }];
        if (list.length) out.push({ id: 'mehr', label: { de: 'Ansagen …', en: 'Announce …' }, tone: 'blue' });
        for (const k of raisable(state, seat)) { const r = RAISES[state.calls[k].level]; const n = callName(state, k); out.push({ id: `kontra:${k}`, label: { de: `${r.de} auf ${n.de}`, en: `${r.en}: ${n.en}` }, tone: 'red', pace: 1.4 }); }
        return out;
      }
      return playable(state, seat).map((card) => ({ id: `karte:${card}`, card }));
    },

    /** Was man anklicken möchte, aber nicht darf (Spielhilfe „Aus“ und „Foul“). */
    tempting(state, seat) {
      if (seat !== state.turn) return [];
      if (state.phase === 'ruf' && !state.opt.selbst) return SUITS.map((s) => `${s}K.0`).filter((c) => state.hands[seat].includes(c) && callable(state, seat)[0][1] === 'K').map((c) => ({ id: `ruf:${c}`, label: { de: cardText(c).de, en: cap(cardText(c).en) }, icon: c[0], tone: 'blue', order: SUITS.indexOf(c[0]), why: { de: 'Diesen König hast du selbst', en: 'You hold this king yourself' } }));
      return [];
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(/:(.*)/); const { phase } = state; const next = () => { state.turn = (state.turn + state.step) % 4; };
      if (phase === 'lizit' || phase === 'wahl') {
        if (verb === 'art') { state.choosing = arg; return; }
        if (verb === 'zurueck') { state.choosing = false; return; }
        state.choosing = false;
        if (verb === 'spiel') {
          const { bird } = KINDS[arg]; if (bird) state.holds[BIRDS[bird].card] = seat;
          state.bids[seat] = arg; if (phase === 'wahl') { begin(state, arg, seat, ctx); return; }
          state.high = { type: arg, seat }; ctx.emit({ type: 'say', seat, sound: 'bid', text: gameName(arg) });
        } else { state.bids[seat] = verb; ctx.emit({ type: 'say', seat, sound: verb === 'weiter' ? 'pass' : 'bid', text: verb === 'weiter' ? { de: 'Weiter', en: 'Pass' } : { de: 'Vorhand', en: 'Forehand' } }); }
        nextBid(state, ctx); return;
      }
      if (phase === 'ruf') {
        state.game.king = arg; ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: `${cardText(arg).de}!`, en: `${cap(cardText(arg).en)}!` } });
        if (kindOf(state).talon) openTalon(state, ctx); else startCalls(state);
        return;
      }
      if (phase === 'talon') {
        if (verb === 'aufgeben') { state.gave = true; state.phase = 'end'; ctx.emit({ type: 'say', seat, sound: 'done', text: { de: 'Ich gebe auf', en: 'I concede' } }); return; }
        take(state, Number(arg)); ctx.emit({ type: 'sound', name: 'take' }); return;
      }
      if (phase === 'ablegen') {
        if (verb === 'leg') { state.pick = state.pick.includes(arg) ? state.pick.filter((c) => c !== arg) : [...state.pick, arg]; return; }
        state.laid = state.pick; state.pick = []; state.hands[seat] = state.hands[seat].filter((c) => !state.laid.includes(c)); const open = state.laid.filter(isT);
        if (open.length) ctx.emit({ type: 'say', seat, text: { de: 'Tarock abgelegt', en: 'Tarock put away' } });
        startCalls(state); return;
      }
      if (phase === 'mit') {
        if (verb === 'mit') { state.also.push({ seat, type: arg }); ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: `Auch ${gameName(arg).de}!`, en: `${gameName(arg).en} too!` } }); }
        next(); if (state.turn === state.game.seat) startCalls(state); return;
      }
      if (phase === 'ansagen') {
        if (verb === 'mehr') { state.choosing = true; return; }
        if (verb === 'zurueck') { state.choosing = false; return; }
        state.choosing = false;
        if (verb === 'ansage') {
          state.calls[arg] = { seat, side: isDeclarer(state, seat), level: 0 }; if (BIRDS[arg]) state.holds[BIRDS[arg].card] = seat;
          reveal(state, seat); state.spoke = true; ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: `${CALLS[arg].de}!`, en: `${CALLS[arg].en}!` } }); return;
        }
        if (verb === 'kontra') { const c = state.calls[arg]; const r = RAISES[c.level]; c.level += 1; state.raises.push({ seat, call: arg }); reveal(state, seat); state.spoke = true; ctx.emit({ type: 'say', seat, sound: c.level % 2 ? 'double' : 'redouble', text: arg === 'spiel' ? { de: `${r.de}!`, en: `${r.en}!` } : { de: `${r.de} ${callName(state, arg).de}!`, en: `${r.en} ${callName(state, arg).en}!` } }); return; }
        if (state.spoke) { state.quiet = 0; state.said = true; } else state.quiet += 1;
        state.spoke = false; next(); passOn(state); return;
      }

      if (verb === 'karte') {
        const before = knownSides(state, -1); state.hands[seat] = state.hands[seat].filter((c) => c !== arg); state.trick.push({ seat, card: arg }); state.log.push({ seat, card: arg }); delete state.holds[arg]; next();
        if (arg === state.game.king && !before.some((x, s) => x && s !== state.game.seat) && before.includes(null)) ctx.emit({ type: 'bonus', sound: 'pair', seat, text: seat === state.game.seat ? { de: 'Allein!', en: 'Alone!' } : { de: 'Partner!', en: 'Partner!' } });
        return;
      }
      if (verb === 'einsammeln') {
        const { trick, game } = state; const w = winnerOf(state, trick); const n = state.winners.length; let gain = sum(trick, (x) => thirds(x.card)); const has = (c) => trick.some((x) => x.card === c);
        if (game.type === 'trischaken') {   // Der Talon wird auf die ersten sechs Stiche verteilt, oder der letzte Stich bekommt ihn ganz
          if (state.opt.talonstich && state.given < 6) { gain += thirds(state.talon[state.given]); state.given += 1; ctx.emit({ type: 'flip' }); } else if (!state.opt.talonstich && n === 11) { gain += sum(state.talon, thirds); state.given = 6; }
        }
        state.eyes[w] += gain; state.tricks[w] += 1; state.winners.push(w); state.trick = []; state.turn = w; state.leader = w; ctx.emit({ type: 'trick', seat: w, value: round(gain) });
        if (state.opt.kaiser !== 'aus' && TRULL.every(has) && trick.find((x) => x.card === PAGAT).seat === w) { state.kaiser = w; ctx.emit({ type: 'bonus', seat: w, text: { de: 'Kaiserstich!', en: 'Emperor’s trick!' } }); }
        const low = isLow(state);
        if (!low && !kindOf(state).plain) for (const b of birds(state)) { const x = trick.find((y) => y.card === BIRDS[b].card); if (x && n === BIRDS[b].trick && x.seat === w) ctx.emit({ type: 'bonus', seat: w, text: b === 'pagat' ? { de: 'Pagat ultimo!', en: 'Pagat ultimo!' } : { de: `${CALLS[b].de}!`, en: `${CALLS[b].en}!` } }); }
        const list = lows(state); const over = low && list.length > 0 && list.every((x) => state.tricks[x.seat] > KINDS[x.type].aim);   // Alle haben schon zu viele Stiche
        if (state.winners.length === 12 || over) state.phase = 'end';
      }
    },

    /** Falsche Karte bei der Spielhilfe „Foul“: Das Spiel ist für die eigene Seite verloren. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'end'; } },

    result(state) {
      if (state.phase !== 'end') return null;
      const r = state.game.type === 'trischaken' ? trischakenResult(state) : isLow(state) ? lowResult(state) : normalResult(state);
      return { ...r, nextDealer: (state.dealer + state.step) % 4 };
    },

    view(state, seat) {
      const { phase, game, trick, opt } = state; const active = this.turn(state); const me = seat >= 0 && active === seat; const sides = knownSides(state, seat); const low = game && isLow(state); const list = game ? lows(state) : [];
      const zones = SEATS.map((s) => ({ id: `hand${s}`, kind: 'hand', owner: s, cards: s === seat || (game && isOpen(state, s)) ? sortHand(state.hands[s]).map((c) => show(c)) : kit.hide(state.hands[s].length, `h${s}-`) }));
      zones.push({ id: 'stich', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });
      if (covered(state)) { const n = game?.type === 'trischaken' ? 6 - state.given : 6; if (n && phase !== 'end' && (phase !== 'play' || game.type === 'trischaken')) zones.push({ id: 'talon', kind: 'stack', count: n, label: { de: 'Talon', en: 'Talon' }, cards: kit.hide(1, 'talon') }); }
      else if (phase === 'talon') for (const h of [0, 1]) zones.push({ id: `talon${h}`, kind: 'row', label: h ? { de: 'Rechts', en: 'Right' } : { de: 'Links', en: 'Left' }, cards: state.talon.slice(h * 3, h * 3 + 3).map((c) => show(c)) });

      const seats = SEATS.map((s) => {
        const badges = [];
        if (phase === 'lizit' || phase === 'wahl') {
          const b = state.bids[s];
          if (b === 'weiter') badges.push({ text: { de: 'Weiter', en: 'Pass' }, tone: 'muted' }); else if (b && b !== 'vorhand') badges.push({ text: gameName(b), tone: state.high?.seat === s ? 'gold' : 'muted' });
          if (s === state.first && b !== 'weiter') badges.push({ text: { de: 'Vorhand', en: 'Forehand' }, tone: 'blue' });
        } else if (game.type === 'trischaken') { if (s === state.first) badges.push({ text: { de: 'Vorhand', en: 'Forehand' }, tone: 'blue' }); }
        else if (low) { const x = list.find((y) => y.seat === s); if (x) badges.push({ text: x.key === 'spiel' ? { de: 'Spieler', en: 'Declarer' } : gameName(x.type), tone: 'gold' }); }
        else if (s === game.seat) badges.push({ text: { de: 'Spieler', en: 'Declarer' }, tone: 'gold' });
        else if (game.king && s === seat) badges.push(sides[s] ? { text: { de: 'Du bist Partner', en: 'You are the partner' }, tone: 'gold' } : { text: { de: 'Du bist Gegner', en: 'You are an opponent' }, tone: 'blue' });
        else if (game.king && sides[s] === true) badges.push({ text: { de: 'Partner', en: 'Partner' }, tone: 'gold' });
        else if (game.king && sides[s] === false && seat >= 0 && sides[seat] === false) badges.push({ text: { de: 'Mit dir', en: 'With you' }, tone: 'blue' });
        return { cards: state.hands[s].length, tricks: state.tricks[s], ...(list.length ? {} : { points: round(state.eyes[s]) }), badges };
      });

      const facts = [];
      if (game) {
        facts.push({ label: { de: 'Spiel', en: 'Contract' }, value: gameName(game.type) });
        if (game.king) facts.push({ label: { de: 'Gerufen', en: 'Called' }, value: { de: cardText(game.king).de, en: cap(cardText(game.king).en) }, icon: game.king[0] });
        const said = Object.keys(state.calls).filter((k) => state.calls[k].level || (k !== 'spiel' && !k.startsWith('mit')));
        const text = (k, l) => { const c = state.calls[k]; if (k === 'spiel') return RAISES[c.level - 1][l]; const n = callName(state, k)[l]; return c.level ? `${n} (${RAISES[c.level - 1][l]})` : n; };
        if (said.length) facts.push({ label: { de: 'Angesagt', en: 'Announced' }, value: { de: said.map((k) => text(k, 'de')).join(', '), en: said.map((k) => text(k, 'en')).join(', ') } });
        const open = state.laid.filter(isT); if (open.length) facts.push({ label: { de: 'Abgelegt', en: 'Put away' }, value: { de: open.map((c) => cardText(c).de).join(', '), en: open.map((c) => cap(cardText(c).en)).join(', ') } });
      } else { facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, value: { de: 'alle Tarock', en: 'all tarocks' } }); if (state.high) facts.push({ label: { de: 'Höchstes Gebot', en: 'Highest bid' }, value: gameName(state.high.type) }); }
      if (doubled(state)) facts.push({ label: { de: 'Radl', en: 'Radl' }, value: state.radl ? { de: `doppelt, noch ${state.radl}`, en: `double, ${state.radl} left` } : { de: 'letztes, doppelt', en: 'the last, double' } });

      let score = null;
      if (game) { const l = rate(state, game.type); const r = 2 ** (state.calls.spiel?.level || 0) * (doubled(state) ? 2 : 1); score = { left: l, right: r, op: '×', total: l * r, leftLabel: { de: 'Wert', en: 'Value' }, rightLabel: r > 1 ? { de: 'Verdoppelt', en: 'Doubled' } : { de: 'Faktor', en: 'Factor' } }; }

      const meters = [];
      if (game?.type === 'trischaken') for (const s of SEATS) meters.push({ label: { de: 'Punkte', en: 'Points' }, seat: s, value: round(state.eyes[s]), max: 70 });
      else if (list.length) for (const x of list) meters.push({ label: { de: 'Stiche', en: 'Tricks' }, seat: x.seat, value: state.tricks[x.seat], max: 12, goal: KINDS[x.type].aim || 1 });
      else if (game && ['play', 'end', 'ansagen'].includes(phase)) {
        const done = phase === 'end'; const sees = done || seat === game.seat; const laid = sees ? sum(state.laid, thirds) : 0; const wins = (side) => sum(SEATS, (s) => (sides[s] === side ? state.eyes[s] : 0));
        const rest = sum(left(state), thirds); const hidden = done && covered(state) ? sum(state.talon, thirds) : 0; const mineTalon = !!game.king && state.talon.includes(game.king); const all = sides.every((x) => x !== null);
        const own = wins(true) + laid + (hidden && mineTalon ? hidden : 0); const foe = wins(false) + rest + (hidden && !mineTalon ? hidden : 0); const need = round(opt.need);
        meters.push({ label: all ? (sides.filter(Boolean).length > 1 ? { de: 'Spielerpartei', en: 'Declaring side' } : { de: 'Spieler', en: 'Declarer' }) : { de: 'Spieler ohne Partner', en: 'Declarer without partner' }, value: round(own), max: 70, goal: need, mine: seat >= 0 && sides[seat] === true });
        if (all) meters.push({ label: { de: 'Gegner', en: 'Opponents' }, value: round(foe), max: 70, goal: round(211 - opt.need), mine: seat >= 0 && sides[seat] === false });
      }

      const n = state.winners.length; let lastTrick = null;
      if (n) {
        const w = state.winners[n - 1]; const cards = state.log.slice((n - 1) * 4, n * 4); lastTrick = { winner: w, cards: cards.map((x) => show(x.card, { by: x.seat })) }; const extra = game.type === 'trischaken' && opt.talonstich && n <= 6 ? state.talon[n - 1] : null;
        const value = exact(sum(cards, (x) => thirds(x.card)) + (extra ? thirds(extra) : 0));
        lastTrick.label = extra ? { de: `Dazu aus dem Talon: ${cardText(extra).de}. Zusammen ${value.de}`, en: `Plus from the talon: ${cardText(extra).en}. Together ${value.en}` } : { de: `Wert: ${value.de}`, en: `Worth ${value.en}` };
      }
      const why = seat >= 0 ? reasons(state, seat) : {};
      return { phase, prompt: makePrompt(state, seat), tip: me ? tip(state, seat) : null, ...(Object.keys(why).length ? { why } : {}), seats, zones, facts, score, meters, lastTrick, dealer: state.dealer };
    },

    /** Verteilt alles, was seat nicht sehen kann, neu. Was der Sitz weiß, steht in where(). */
    determinize(state, seat, rng) {
      const s = copy(state); if (s.phase === 'end') return s;
      if (s.turn !== seat) { s.choosing = false; s.pick = []; }
      const { pool, room, may } = where(state, seat); const at = [[], [], [], [], [], []];
      const deal = () => {
        for (const l of at) l.length = 0;
        // Karte unterbringen. Ist an allen erlaubten Orten alles voll, rückt entlang einer Kette je eine Karte weiter.
        const put = (card) => {
          const spots = may.get(card); let free = 0; for (const p of spots) free += room[p] - at[p].length;
          if (free > 0) { let y = rng() * free; for (const p of spots) { y -= room[p] - at[p].length; if (y < 0) { at[p].push(card); return true; } } }
          const from = new Map(spots.map((p) => [p, null]));
          for (const p of from.keys()) {
            if (at[p].length < room[p]) { let q = p; while (from.get(q)) { const step = from.get(q); at[step.p].splice(at[step.p].indexOf(step.card), 1); at[q].push(step.card); q = step.p; } at[q].push(card); return true; }
            const off = Math.floor(rng() * at[p].length); for (let k = 0; k < at[p].length; k++) { const c = at[p][(k + off) % at[p].length]; for (const q of may.get(c)) if (!from.has(q)) from.set(q, { p, card: c }); }
          }
          return false;
        };
        return kit.shuffle(pool, rng).sort((a, b) => may.get(a).length - may.get(b).length).every((c) => put(c));
      };
      const ok = deal();
      if (!ok) { s.loose = true; const mixed = kit.shuffle(pool, rng); for (let p = 0; p < 6; p++) at[p] = mixed.splice(0, room[p]); }   // Kommt nicht vor, solange where() stimmt (siehe Tests)
      for (const p of SEATS) if (room[p]) s.hands[p] = at[p];
      if (room[4]) s.laid = state.laid.filter(isT).concat(at[4]); if (room[5]) s.talon = state.talon.slice(0, 6 - room[5]).concat(at[5]);
      return s;
    },
  };
};
