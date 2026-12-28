/*
 * Doppelkopf nach den Turnierspielregeln des Deutschen Doppelkopf-Verbands (DDV),
 * dazu einige verbreitete Hausregeln als Optionen.
 *
 * Ablauf: Vorbehaltsrunde → zwölf Stiche → Abrechnung.
 * Wer zu Re gehört, steht im Normalspiel nirgends im Zustand. Es wird immer aus den
 * Kreuz-Damen (Hand und gespielte Karten) abgeleitet, damit nichts auseinanderlaufen kann.
 *
 * Hausregeln mit eigenen Abschnitten
 *   Armut:        armut-legen → armut-fragen → armut-tauschen → play
 *   Schwarze Sau: play → sau (Solo wählen) → play
 *   Genscher:     state.game.type 'genscher' hält fest, wer ab wann mit wem spielt
 *   Pflichtsolo:  state.pflicht, über carry von Runde zu Runde weitergereicht
 *   Nullsolo:     endet mit dem ersten Stich des Alleinspielers, Augen zählen nicht
 *   Schweinchen:  state.pigs, state.supers und state.hypers nennen den Sitz, sobald sie angesagt sind
 * Zu fünft setzt der Geber aus. Das regelt die Hülle ganz unten, innen sitzen immer vier.
 */
export default (kit) => {
  const { suit, rank, face, eyes, show, sum, SUIT_NAMES } = kit;

  const SEATS = [0, 1, 2, 3];
  const SUIT_POWER = { C: 3, S: 2, H: 1, D: 0 };
  const FEHL_POWER = { 9: 0, J: 1, Q: 2, K: 3, T: 4, A: 5 };
  const SOLOS = ['Q', 'J', 'C', 'S', 'H', 'D', 'N'];
  const SOLO_NAME = {
    Q: { de: 'Damensolo', en: 'Queens solo' }, J: { de: 'Bubensolo', en: 'Jacks solo' },
    C: { de: 'Kreuzsolo', en: 'Clubs solo' }, S: { de: 'Piksolo', en: 'Spades solo' },
    H: { de: 'Herzsolo', en: 'Hearts solo' }, D: { de: 'Karosolo', en: 'Diamonds solo' },
    N: { de: 'Fleischlos', en: 'No trumps' }, K: { de: 'Königssolo', en: 'Kings solo' },
    M: { de: 'Damen-Buben-Solo', en: 'Queens and jacks solo' }, O: { de: 'Köhler', en: 'Köhler' }, X: { de: 'Nullsolo', en: 'Null solo' },
  };
  /** Trumpfarten aus Bildern: Diese Ränge sind Trumpf, der erste ist der höchste. */
  const COURTS = { Q: 'Q', J: 'J', K: 'K', M: 'QJ', O: 'KQJ' };
  const noTrumps = (m) => m === 'N' || m === 'X';
  const PARTY = { re: { de: 'Re', en: 'Re' }, kontra: { de: 'Kontra', en: 'Kontra' } };
  /** Absagen. Stufe 1 bis 4; die Gegenpartei muss unter limit bleiben. */
  const LEVELS = [
    null,
    { id: '90', limit: 90, name: { de: 'keine 90', en: 'no 90' } },
    { id: '60', limit: 60, name: { de: 'keine 60', en: 'no 60' } },
    { id: '30', limit: 30, name: { de: 'keine 30', en: 'no 30' } },
    { id: '0', limit: 0, name: { de: 'schwarz', en: 'schwarz' } },
  ];
  const other = (party) => (party === 're' ? 'kontra' : 're');
  const cap = (text) => text[0].toUpperCase() + text.slice(1);
  const say = (ctx, seat, sound, de, en) => ctx.emit({ type: 'say', sound, seat, text: { de, en } });
  const NUMBER = [{ de: 'kein', en: 'no' }, { de: 'ein', en: 'one' }, { de: 'zwei', en: 'two' }, { de: 'drei', en: 'three' }];

  /**
   * Hausregeln der Partie. Was ohne eine andere Regel keinen Sinn hat, wird hier noch einmal
   * abgeschaltet, denn setup() bekommt die Optionen auch ungeprüft.
   */
  function rules(o) {
    const on = (id) => o[id] === true;
    const dullen = o.dullen !== false;
    const zweite = dullen && on('zweiteDulle');
    return {
      neunen: o.neunen !== false, dullen, zweiteDulle: !!o.zweiteDulle, letztedulle: zweite && on('letztedulle'),
      schweinchen: !!o.schweinchen, superschweinchen: !!o.schweinchen && on('superschweinchen'),
      karlchen: o.karlchen !== false, karlchenfang: on('karlchenfang'), fuchsend: on('fuchsend'), dullenfang: zweite && on('dullenfang'),
      armut: on('armut'), schmeissen: on('schmeissen'), klaerung: on('klaerung'), koenigssolo: on('koenigssolo'), pflichtsolo: on('pflichtsolo'),
      genscher: on('genscher'), schwarzesau: ['bock', 'immer'].includes(o.schwarzesau) && !(o.schwarzesau === 'bock' && !o.bock) ? o.schwarzesau : 'aus',
      verdoppeln: on('verdoppeln'), pflichtansage: on('pflichtansage'), feigheit: on('feigheit'),
      bock: !!o.bock, bockherz: o.bockherz !== false, bocknull: o.bocknull !== false, bock120: on('bock120'), bockansage: on('bockansage'),
      // Was hier steht, fehlt in älteren Spielständen. Ohne Angabe gilt die übliche Regel.
      pigMode: o.schweinchen && ['zweites', 'ansage'].includes(o.schweinwann) ? o.schweinwann : 'gleich',
      hyperschweinchen: !!o.schweinchen && on('superschweinchen') && on('hyperschweinchen'), bareSolo: dullen && o.solodullen === false,
      mischsolo: ['db', 'dbk'].includes(o.mischsolo) ? o.mischsolo : 'aus', nullsolo: on('nullsolo'), soloLead: o.soloaufspiel === 'solist',
      throwMore: on('schmeissen') && ['augen', 'alles'].includes(o.schmeissanlass) ? o.schmeissanlass : 'wenig', poorPlain: on('armut') && o.armuttausch === 'fehl',
      clearBy: o.klaerfrist === 2 ? 2 : 3, herzdurchlauf: on('herzdurchlauf'), noOld: o.gegenalte === false,
      callWorth: on('verdoppeln') ? 0 : [0, 1].includes(o.ansagewert) ? o.ansagewert : 2, fristen: ['streng', 'locker'].includes(o.fristen) ? o.fristen : 'ddv',
      bocksolo: on('bocksolo'), bocktwice: o.bockstapel === 'doppelt',
    };
  }
  /** Alle Soli, die gerade zur Wahl stehen. Mitten in der Schwarzen Sau gibt es kein Nullsolo, da sind schon Stiche gefallen. */
  const solosOf = ({ opt, phase }) => {
    const list = opt.koenigssolo ? ['Q', 'J', 'K', ...SOLOS.slice(2)] : SOLOS.slice();
    if (['db', 'dbk'].includes(opt.mischsolo)) list.push('M');
    if (opt.mischsolo === 'dbk') list.push('O');
    if (opt.nullsolo && phase !== 'sau') list.push('X');
    return list;
  };

  /* ---------------------------------------------------------------- */
  /* Karten: Trumpf, Stärke, Bedienen                                  */
  /* ---------------------------------------------------------------- */
  /** Trumpfart: 'D' im Normalspiel, sonst die des Solos ('Q','J','K','M','O','C','S','H','D','N','X'). Nach der Schwarzen Sau wechselt sie mitten im Spiel. */
  const mode = (state) => (state.game && state.game.solo ? state.game.solo : 'D');
  /** Superschweinchen: die Karo-Neunen, ohne Neunen im Spiel die Karo-Zehnen. */
  const superFace = (opt) => (opt.neunen ? 'D9' : 'DT');

  /** Sind die Herz-Zehnen gerade Trumpf? Mit einer Hausregel gilt das im Farbsolo nicht. */
  const dullenOn = (state) => state.opt.dullen && !(state.opt.bareSolo && state.game && state.game.solo);

  /**
   * Trumpfstärke, -1 = kein Trumpf. pigs: Karo-Asse sind Schweinchen, supers: dazu gibt es
   * Superschweinchen, hypers: und darüber die Karo-Könige als Hyperschweinchen.
   */
  function trumpPower(card, m, opt, pigs, supers, hypers, dullen = opt.dullen) {
    const s = card[0];
    const r = card[1];
    if (noTrumps(m)) return -1;
    if (COURTS[m]) { const i = COURTS[m].indexOf(r); return i < 0 ? -1 : 80 - i * 10 + SUIT_POWER[s]; }
    if (s === 'H' && r === 'T' && dullen) return 100;
    if (hypers && m === 'D' && s === 'D' && r === 'K') return 130;
    if (pigs && m === 'D' && s === 'D' && r === 'A') return 110;
    if (supers && m === 'D' && face(card) === superFace(opt)) return 120;
    if (r === 'Q') return 90 + SUIT_POWER[s];
    if (r === 'J') return 80 + SUIT_POWER[s];
    return s === m ? 70 + FEHL_POWER[r] : -1;
  }
  const isTrump = (card, state) => trumpPower(card, mode(state), state.opt, false, false, false, dullenOn(state)) >= 0;
  /** Farbgruppe zum Bedienen: 'T' oder die Fehlfarbe. */
  const group = (card, state) => (isTrump(card, state) ? 'T' : suit(card));

  function trickWinner(state, trick) {
    const m = mode(state);
    const pigs = state.pigs !== null;
    const dullen = dullenOn(state);
    const strength = (card, lead) => {
      const t = trumpPower(card, m, state.opt, pigs, state.supers !== null, state.hypers != null, dullen);
      if (t >= 0) return t;
      return !isTrump(lead, state) && suit(card) === suit(lead) ? FEHL_POWER[rank(card)] : -1;
    };
    // Im letzten Stich kann nach Hausregel doch die erste Dulle gelten
    const second = state.opt.zweiteDulle && !(state.opt.letztedulle && state.winners.length === state.size - 1);
    const later = (card) => second && face(card) === 'HT' && trumpPower(card, m, state.opt, pigs, false, false, dullen) === 100;
    return trick[kit.trickWinner(trick.map((x) => x.card), strength, later)].seat;
  }

  function playable(state, seat) {
    const hand = state.hands[seat];
    if (!state.trick.length) return hand;
    const lead = group(state.trick[0].card, state);
    const must = hand.filter((c) => group(c, state) === lead);
    return must.length ? must : hand;
  }

  /** Trumpf nach Stärke, dann Fehlfarben abwechselnd schwarz und rot, je Farbe absteigend. */
  function sortHand(state, seat) {
    const hand = state.hands[seat];
    const m = mode(state);
    const pigs = state.pigs === seat || (pigMode(state) === 'gleich' && holdsPiglets(state, seat));
    const supers = state.supers === seat || holdsSupers(state, seat);
    const hypers = state.hypers === seat || holdsHypers(state, seat);
    const dullen = dullenOn(state);
    const power = (c) => trumpPower(c, m, state.opt, pigs, supers, hypers, dullen);
    const trumps = hand.filter((c) => isTrump(c, state)).sort((a, b) => power(b) - power(a) || (a < b ? -1 : 1));
    const by = (s) => hand.filter((c) => !isTrump(c, state) && suit(c) === s).sort((a, b) => FEHL_POWER[rank(b)] - FEHL_POWER[rank(a)] || (a < b ? -1 : 1));
    const black = ['C', 'S'].map(by).filter((l) => l.length);
    const red = ['H', 'D'].map(by).filter((l) => l.length);
    const [first, second] = red.length > black.length ? [red, black] : [black, red];
    const out = trumps;
    for (let i = 0; i < 2; i++) { if (first[i]) out.push(...first[i]); if (second[i]) out.push(...second[i]); }
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Parteien                                                          */
  /* ---------------------------------------------------------------- */
  const isQueen = (card) => card[0] === 'C' && card[1] === 'Q';
  const isFox = (card) => card[0] === 'D' && card[1] === 'A';
  const isBlackLady = (card) => card[0] === 'S' && card[1] === 'Q';
  const isKingD = (card) => card[0] === 'D' && card[1] === 'K';
  const played = (state, seat, test) => { let n = 0; for (const x of state.log) if (x.seat === seat && test(x.card)) n++; return n; };
  const heldQueens = (state, seat) => state.hands[seat].filter(isQueen).length + played(state, seat, isQueen);
  /** Beide Karo-Asse auf der Hand, und die Regel gilt in diesem Spiel. */
  const holdsPiglets = (state, seat) => state.opt.schweinchen && mode(state) === 'D' && state.hands[seat].filter(isFox).length === 2;
  /** Wann werden zwei Karo-Asse zu Schweinchen? 'gleich', 'zweites' (nur das zweite) oder 'ansage' (vor der eigenen ersten Karte) */
  const pigMode = (state) => state.opt.pigMode || 'gleich';
  /** Darf dieser Sitz seine Schweinchen jetzt ansagen? Danach ist es zu spät. */
  const canPig = (state, seat) => pigMode(state) === 'ansage' && state.phase === 'play' && state.pigs === null && state.trick.length < 4 && holdsPiglets(state, seat) && !played(state, seat, () => true);
  /** Beide Karo-Könige auf der Hand, und Superschweinchen sind schon angesagt. */
  const holdsHypers = (state, seat) => !!state.opt.hyperschweinchen && state.supers !== null && mode(state) === 'D' && state.hands[seat].filter(isKingD).length === 2;
  /** Beide Karo-Neunen (ohne Neunen: Zehnen) auf der Hand, und Schweinchen sind schon angesagt. */
  const holdsSupers = (state, seat) => state.opt.superschweinchen && state.pigs !== null && mode(state) === 'D' && state.hands[seat].filter((c) => face(c) === superFace(state.opt)).length === 2;

  /** Wird ein Spiel ohne Vorbehalt zur Schwarzen Sau? Immer, oder nur in der Runde nach einer Bockrunde. */
  const sowTime = (state) => state.opt.schwarzesau === 'immer' || (state.sau > 0 && !state.bock);
  /** Solange niemand weiß, wer mit wem spielt: Hochzeit ohne Partner, Schwarze Sau ohne Alleinspieler, Armut ohne Abnehmer. */
  function unsettled(state) {
    const g = state.game;
    return (g.type === 'hochzeit' && !g.clarified) || (g.type === 'sau' && g.seat === null) || (g.type === 'armut' && g.partner === null);
  }

  /** Wahre Partei eines Sitzes: 're', 'kontra' oder null (Hochzeit noch nicht geklärt). */
  function partyOf(state, seat) {
    const g = state.game;
    if (!g) return heldQueens(state, seat) ? 're' : 'kontra';
    if (g.type === 'genscher') return seat === g.seat || seat === g.mate ? g.side : other(g.side);
    if (g.type === 'solo') return seat === g.seat ? 're' : 'kontra';
    if (g.type === 'sau') return g.seat === null ? null : seat === g.seat ? 're' : 'kontra';
    if (g.type === 'armut') return seat === g.seat || seat === g.partner ? 're' : g.partner === null ? null : 'kontra';
    if (g.type === 'hochzeit') {
      if (seat === g.seat || seat === g.partner) return 're';
      return g.clarified ? 'kontra' : null;
    }
    return heldQueens(state, seat) ? 're' : 'kontra';
  }

  /** Sitz, der allein spielt (Solo, stilles Solo, missglückte Hochzeit, Schwarze Sau), sonst null. */
  function soloist(state) {
    const g = state.game;
    if (g.type === 'genscher' || g.type === 'armut') return null;
    if (g.type === 'solo' || g.type === 'sau') return g.seat;
    if (g.type === 'hochzeit') return g.clarified && g.partner === null ? g.seat : null;
    const both = SEATS.find((s) => heldQueens(state, s) === 2);
    return both === undefined ? null : both;
  }

  /** Farben, die ein Sitz nachweislich nicht mehr hat (nicht bedient). */
  function voids(state) {
    const out = SEATS.map(() => ({}));
    let lead = null;
    state.log.forEach((x, i) => {
      const g = group(x.card, state);
      if (i % 4 === 0) lead = g;
      else if (g !== lead) out[x.seat][lead] = true;
    });
    return out;
  }

  /** Was der ganze Tisch über die Parteien wissen kann. */
  function publicParties(state) {
    const g = state.game;
    if (!g) return [null, null, null, null];
    if (state.phase === 'end' || g.type !== 'normal') return SEATS.map((s) => partyOf(state, s));
    return queenParties(state, state.said.slice());
  }
  /**
   * Schlüsse aus den Kreuz-Damen im Normalspiel. out: Parteien, die schon durch Ansagen bekannt
   * sind. Nach einem Genscher zählt das nur noch dafür, wer die Kreuz-Damen haben kann.
   */
  function queenParties(state, out) {
    const gone = voids(state);
    let re = 0;
    for (const s of SEATS) {
      const n = played(state, s, isQueen);
      if (n === 2) return SEATS.map((x) => (x === s ? 're' : 'kontra'));
      if (n === 1) out[s] = 're';
      else if (gone[s].T && !out[s]) out[s] = 'kontra';
      if (out[s] === 're') re++;
    }
    if (re === 2) return out.map((p) => p || 'kontra');
    if (out.filter((p) => p === 'kontra').length === 3) return out.map((p) => p || 're');
    return out;
  }
  /** Öffentlich bekannter Alleinspieler oder null. */
  function publicSoloist(state) {
    if (!state.game) return null;
    const known = publicParties(state);
    return known.every(Boolean) && known.filter((p) => p === 're').length === 1 ? known.indexOf('re') : null;
  }

  /* ---------------------------------------------------------------- */
  /* An- und Absagen                                                   */
  /* ---------------------------------------------------------------- */
  /** Hausregel mit lockeren Fristen: so viele Karten braucht man noch, mit Neunen und ohne. */
  const EASY = { 12: [11, 9, 6, 3, 1], 10: [9, 8, 5, 3, 1] };
  /** Mindestzahl Handkarten für Re/Kontra (0) und die Absagen (1 bis 4). */
  function deadline(state, level) {
    const g = state.game.from || state.game;
    const shift = (g.type === 'hochzeit' || g.type === 'sau') && g.clarified ? g.clarified - 1 : 0;
    if (state.opt.fristen === 'locker') return Math.max(1, EASY[state.size][level] - shift);
    return state.size - (state.opt.fristen === 'streng' ? 0 : 1) - shift - level;
  }

  /** Nächste erlaubte Ansage eines Sitzes: 0 = Re/Kontra, 1 bis 4 = Absage, null = keine. */
  function nextCall(state, seat) {
    if (state.phase !== 'play' || state.trick.length === 4) return null;
    if (unsettled(state)) return null;
    const party = partyOf(state, seat);
    const n = state.hands[seat].length;
    const mine = state.calls[party];
    const theirs = state.calls[other(party)];
    if (!mine) {
      if (n >= deadline(state, 0)) return 0;
      // Erwiderung: eine Karte weniger, als die Gegenseite für ihre letzte Ansage brauchte
      return theirs && n >= deadline(state, theirs.level) - 1 ? 0 : null;
    }
    // Nach einer verspäteten Erwiderung sind keine eigenen Absagen mehr möglich.
    if (mine.late || mine.level === 4 || state.game.solo === 'X') return null;   // beim Nullsolo gibt es nichts abzusagen
    return n >= deadline(state, mine.level + 1) ? mine.level + 1 : null;
  }

  /** Merkt sich, wer was gesagt hat (für Abzeichen und für die Schlüsse der anderen). */
  function remember(state, seat, party, level) {
    if (state.said[seat] !== party) { state.said[seat] = party; state.saidAt[seat] = state.log.length; }
    state.last[seat] = level;
  }

  function callAction(state, seat) {
    const level = nextCall(state, seat);
    if (level === null) return [];
    const party = partyOf(state, seat);
    const theirs = state.calls[other(party)];
    const min = level === 0 && theirs ? Math.min(deadline(state, 0), deadline(state, theirs.level) - 1) : deadline(state, level);
    const group_ = { de: `Ansagen, solange du mindestens ${min} Karten hast`, en: `Announce while you hold at least ${min} cards` };
    if (level === 0) {
      return [{ id: `sagen:${party}`, label: { de: `${PARTY[party].de} ansagen`, en: `Announce ${PARTY[party].en}` }, tone: 'red', quiet: true, group: group_ }];
    }
    const l = LEVELS[level];
    return [{ id: `sagen:${l.id}`, label: { de: `${cap(l.name.de)} absagen`, en: `Announce ${l.name.en}` }, tone: 'red', quiet: true, group: group_ }];
  }

  /* ---------------------------------------------------------------- */
  /* Abrechnung                                                        */
  /* ---------------------------------------------------------------- */
  /**
   * Hat eine Partei ihr Ziel erreicht? (DDV 7.1)
   * r: { eyes: {re,kontra}, tricks: {re,kontra}, calls: {re,kontra} }
   */
  function reached(r, party) {
    const opp = other(party);
    const own = r.calls[party] ? r.calls[party].level : 0;
    const their = r.calls[opp] ? r.calls[opp].level : 0;
    if (own === 4) return r.tricks[opp] === 0;
    if (own > 0) return r.eyes[opp] < LEVELS[own].limit;
    if (their === 4) return r.tricks[party] > 0;
    if (their > 0) return r.eyes[party] >= LEVELS[their].limit;
    // Ohne Absagen: Re braucht 121, Kontra 120. Hat nur Kontra angesagt, ist es umgekehrt.
    const onlyKontra = !!r.calls.kontra && !r.calls.re;
    return r.eyes[party] >= ((party === 're') === onlyKontra ? 120 : 121);
  }

  /** Augen, die eine Partei nach heutigem Stand der Ansagen braucht (für die Anzeige). */
  function goal(calls, party) {
    const own = calls[party] ? calls[party].level : 0;
    const their = calls[other(party)] ? calls[other(party)].level : 0;
    if (own > 0) return own === 4 ? 240 : 241 - LEVELS[own].limit;
    if (their > 0) return their === 4 ? 1 : LEVELS[their].limit;
    return (party === 're') === (!!calls.kontra && !calls.re) ? 120 : 121;
  }

  /**
   * Abrechnung eines Spiels nach DDV 7.2.
   * r: { eyes, tricks, calls, bonus: [{ type, party }], solo: Sitz|null, bock, verdoppeln, feigheit,
   *      callWorth: Punkte für Re und Kontra (sonst 2), noOld: kein Punkt gegen die Alten, nullsolo }
   * Ergebnis: winner ('re'|'kontra'|null), items (Rechenweg), value aus Sicht der
   * Siegerpartei (ohne Sieger: aus Sicht von Re), coward: Partei, die nach der Regel „Feigheit“ verliert.
   */
  const NULL_WORTH = 3;
  function settle(r) {
    const { callWorth = 2 } = r;
    const re = r.nullsolo ? r.tricks.re === 0 : reached(r, 're');
    let winner = re ? 're' : r.nullsolo || reached(r, 'kontra') ? 'kontra' : null;
    let coward = null;
    if (r.feigheit && winner && r.solo === null) {
      // Leiter: Sieg, unter 90, unter 60, unter 30, schwarz. Mehr als zwei Stufen über der eigenen Ansage ist feige.
      const opp = other(winner);
      const got = r.tricks[opp] === 0 ? 5 : 1 + LEVELS.filter((l) => l && l.limit && r.eyes[opp] < l.limit).length;
      if (got - (r.calls[winner] ? r.calls[winner].level + 1 : 0) > 2) { coward = winner; winner = opp; }
    }
    const items = [];
    const add = (party, value, de, en) => items.push({ party, value, label: { de, en } });

    if (winner) add(winner, 1, 'Gewonnen', 'Game won');
    if (winner === 'kontra' && r.solo === null && !r.noOld) add('kontra', 1, 'Gegen die Alten', 'Against the old ladies');

    if (r.nullsolo) {   // fester Wert, Augen und Stufen zählen nicht
      add(winner, NULL_WORTH - 1, 'Nullsolo', 'Null solo');
      for (const party of ['re', 'kontra']) {
        if (r.calls[party]) items.push({ party: winner, value: callWorth, ...(r.verdoppeln ? { times: 2 } : null), label: { de: `${PARTY[party].de} angesagt`, en: `${PARTY[party].en} announced` } });
      }
      let value = 0;
      for (const i of items) value = i.times ? value * i.times : value + i.value;
      return { winner, items: items.filter((i) => i.times || i.value), side: winner, value, coward: null };
    }

    // Gespielte Stufen. Mit Sieger zählen sie für ihn, ohne Sieger für die Partei, die sie geschafft hat.
    for (const party of ['re', 'kontra']) {
      const opp = other(party);
      for (let l = 1; l <= 4; l++) {
        if (l === 4 ? r.tricks[opp] > 0 : r.eyes[opp] >= LEVELS[l].limit) break;
        if (l === 4) add(winner || party, 1, 'Schwarz gespielt', 'All tricks taken');
        else add(winner || party, 1, `Unter ${LEVELS[l].limit} gespielt`, `Under ${LEVELS[l].limit}`);
      }
    }
    if (winner) {
      for (const party of ['re', 'kontra']) {
        const call = r.calls[party];
        if (!call) continue;
        const who = PARTY[party];
        if (!r.verdoppeln && callWorth) add(winner, callWorth, `${who.de} angesagt`, `${who.en} announced`);
        for (let l = 1; l <= call.level; l++) add(winner, 1, `${who.de}: „${LEVELS[l].name.de}“ abgesagt`, `${who.en}: “${LEVELS[l].name.en}” announced`);
      }
    }
    // Mehr geschafft, als die Absage der Gegenseite zulassen wollte
    for (const party of ['re', 'kontra']) {
      const their = r.calls[other(party)] ? r.calls[other(party)].level : 0;
      for (let l = 1; l <= their; l++) {
        const need = LEVELS[l].limit === 0 ? 30 : LEVELS[l].limit + 30;
        if (r.eyes[party] >= need) add(winner || party, 1, `${need} Augen gegen „${LEVELS[l].name.de}“`, `${need} points against “${LEVELS[l].name.en}”`);
      }
    }
    // Hausregel: Re und Kontra verdoppeln alles bis hierher. Die Sonderpunkte danach bleiben einfach.
    if (winner && r.verdoppeln) {
      for (const party of ['re', 'kontra']) if (r.calls[party]) items.push({ party: winner, times: 2, label: { de: `${PARTY[party].de} angesagt`, en: `${PARTY[party].en} announced` } });
    }
    if (r.solo === null) {
      const text = {
        fuchs: { de: 'Fuchs gefangen', en: 'Fox caught' },
        doppelkopf: { de: 'Doppelkopf', en: 'Doppelkopf' },
        karlchen: { de: 'Karlchen macht den letzten Stich', en: 'Charlie wins the last trick' },
        karlchenfang: { de: 'Karlchen gefangen', en: 'Charlie caught' },
        fuchsend: { de: 'Fuchs macht den letzten Stich', en: 'Fox wins the last trick' },
        dullenfang: { de: 'Dulle gefangen', en: 'Dulle caught' },
        herz: { de: 'Herzstich durchgelaufen', en: 'Hearts all the way round' },
      };
      for (const b of r.bonus) add(b.party, 1, `${text[b.type].de} (${PARTY[b.party].de})`, `${text[b.type].en} (${PARTY[b.party].en})`);
    }
    const side = winner || 're';
    let value = 0;
    for (const i of items) { if (i.times) value *= i.times; else value += i.party === side ? i.value : -i.value; }
    return { winner, items, side, value, coward };
  }

  /** Zahlen für settle() aus einem Zustand. */
  function summary(state) {
    const re = SEATS.map((s) => partyOf(state, s) === 're');
    const by = (list) => ({ re: sum(SEATS, (s) => (re[s] ? list[s] : 0)), kontra: sum(SEATS, (s) => (re[s] ? 0 : list[s])) });
    const bonus = [];
    for (const b of state.bonus) {
      const party = re[b.seat] ? 're' : 'kontra';
      if (b.from !== undefined && re[b.from] === re[b.seat]) continue; // beim Partner gelandet
      bonus.push({ type: b.type, party });
    }
    return { eyes: by(state.eyes), tricks: by(state.tricks), calls: state.calls, bonus, solo: soloist(state), bock: state.bock > 0, verdoppeln: state.opt.verdoppeln, feigheit: state.opt.feigheit, callWorth: state.opt.callWorth ?? 2, noOld: !!state.opt.noOld, nullsolo: state.game.solo === 'X' };
  }

  /**
   * Falsche Karte bei der Spielhilfe „Foul“: Die Partei verliert sofort, einen Punkt zusätzlich gibt es für das Foul.
   * Stehen die Parteien noch nicht fest (Hochzeit vor dem Klärungsstich), zahlt der Fehler allein wie ein Alleinspieler.
   */
  function fouled(state, r) {
    const open = SEATS.some((s) => !partyOf(state, s)); const side = open ? 're' : partyOf(state, state.foul); const winner = other(side);
    const items = [{ party: winner, value: 1, label: { de: 'Gewonnen', en: 'Game won' } }, { party: winner, value: 1, label: { de: `{s${state.foul}}: falsche Karte gespielt`, en: `{s${state.foul}}: played a wrong card` } }];
    let value = 2;
    for (const p of ['re', 'kontra']) {
      if (!r.calls[p] || open) continue;
      value = r.verdoppeln ? value * 2 : value + r.callWorth;
      if (r.verdoppeln || r.callWorth) items.push({ party: winner, value: r.callWorth || 2, ...(r.verdoppeln ? { times: 2 } : null), label: { de: `${PARTY[p].de} angesagt`, en: `${PARTY[p].en} announced` } });
    }
    return { winner, items, side: winner, value, coward: null, open };
  }

  /** Meldet Sonderpunkte, sobald der Tisch weiß, dass sie zählen. */
  const BONUS_CALL = {
    fuchs: { de: 'Fuchs gefangen!', en: 'Fox caught!' }, doppelkopf: { de: 'Doppelkopf!', en: 'Doppelkopf!' }, karlchen: { de: 'Karlchen!', en: 'Charlie!' },
    karlchenfang: { de: 'Karlchen gefangen!', en: 'Charlie caught!' }, fuchsend: { de: 'Fuchs am End!', en: 'Fox at the end!' }, dullenfang: { de: 'Dulle gefangen!', en: 'Dulle caught!' },
    herz: { de: 'Herzstich!', en: 'Hearts trick!' },
  };
  function announceBonus(state, ctx) {
    if (state.game.type === 'solo' || state.game.type === 'sau') return;
    const known = publicParties(state);
    if (publicSoloist(state) !== null) return;
    for (const b of state.bonus) {
      if (b.shown) continue;
      if (b.from !== undefined) {
        if (!known[b.seat] || !known[b.from]) continue;
        b.shown = true;
        if (known[b.seat] !== known[b.from]) ctx.emit({ type: 'bonus', seat: b.seat, text: BONUS_CALL[b.type], value: 1 });
      } else {
        b.shown = true;
        ctx.emit({ type: 'bonus', seat: b.seat, text: BONUS_CALL[b.type], value: 1 });
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /* Geben, Schmeißen, Vorbehalte                                      */
  /* ---------------------------------------------------------------- */
  /** Alles, was mit frischen Karten neu beginnt. Bockrunden und Pflichtsoli bleiben daneben stehen. */
  function dealt(cards, first) {
    const size = cards.length / 4;
    return {
      phase: 'vorbehalt', hands: SEATS.map((s) => cards.slice(s * size, (s + 1) * size)),
      turn: first, lead: first, bids: [null, null, null, null], choosing: false, forced: false, game: null,
      trick: [], log: [], winners: [], eyes: [0, 0, 0, 0], tricks: [0, 0, 0, 0],
      calls: { re: null, kontra: null }, said: [null, null, null, null], saidAt: [null, null, null, null], last: [null, null, null, null],
      pigs: null, supers: null, hypers: null, bonus: [], hearts: false, armut: null, must: null,
    };
  }
  /** Neu geben in derselben Runde, der Geber bleibt. */
  function dealAgain(state, ctx) {
    const cards = state.hands.flat().sort();
    ctx.emit({ type: 'deal' });
    Object.assign(state, dealt(kit.shuffle(cards, ctx.rng), state.first));
  }

  const trumpsOf = (state, cards) => cards.filter((c) => isTrump(c, state));
  /** Höchstens drei Trümpfe: Dann darf man eine Armut anmelden. */
  const isPoor = (state, seat) => state.opt.armut && trumpsOf(state, state.hands[seat]).length <= 3;

  /** Ein Blatt, mit dem man neu geben lassen darf: Grund als Text, sonst null. */
  function misdeal(state, seat) {
    if (!state.opt.schmeissen) return null;
    const hand = state.hands[seat];
    const n = (test) => hand.filter((c) => test(rank(c))).length;
    const nines = n((r) => r === '9');
    const kings = n((r) => r === 'K');
    const full = n((r) => r === 'A' || r === 'T');
    if (nines >= 5) return { de: `${nines} Neunen`, en: `${nines} nines` };
    if (kings >= 5) return { de: `${kings} Könige`, en: `${kings} kings` };
    if (full >= 8) return { de: `${full} Volle`, en: `${full} aces and tens` };
    const { throwMore } = state.opt;
    if (throwMore === 'augen' || throwMore === 'alles') {
      const points = sum(hand, eyes);
      if (points >= 90 || points <= 30) return { de: `${points} Augen`, en: `${points} card points` };
    }
    if (throwMore === 'alles') {
      const aces = n((r) => r === 'A');
      const trumps = trumpsOf(state, hand).length;
      if (aces >= 5) return { de: `${aces} Asse`, en: `${aces} aces` };
      if (nines + kings >= 8) return { de: `${nines + kings} Könige und Neunen`, en: `${nines + kings} kings and nines` };
      if (trumps <= 3 && !state.opt.armut) return { de: `nur ${NUMBER[trumps].de} ${trumps > 1 ? 'Trümpfe' : 'Trumpf'}`, en: `only ${NUMBER[trumps].en} trump${trumps === 1 ? '' : 's'}` };
    }
    const low = hand.every((c) => trumpPower(c, 'D', state.opt, false) < 80) && !holdsPiglets(state, seat);
    return low ? { de: 'kein hoher Trumpf', en: 'no high trump' } : null;
  }

  /** Offenes Pflichtsolo? Wer es zum ersten Mal spielt, hat es damit erledigt. */
  const owesSolo = (state, seat) => !!state.pflicht && !state.pflicht.done[seat];

  function startSolo(state, ctx, seat, solo) {
    state.game = { type: 'solo', solo, seat };
    if (owesSolo(state, seat)) {
      state.game.duty = true;
      state.lead = seat;   // Im Pflichtsolo spielt der Alleinspieler selbst aus
    }
    if (state.opt.soloLead) state.lead = seat;   // nach Hausregel in jedem Solo
    say(ctx, seat, 'announce', `${SOLO_NAME[solo].de}`, `${SOLO_NAME[solo].en}`);
  }

  const CLEAR = {
    fremd: { de: 'erster fremder Stich', en: 'first trick by another player' },
    trumpf: { de: 'erster fremder Trumpfstich', en: 'first trump trick by another player' },
    fehl: { de: 'erster fremder Fehlstich', en: 'first plain-suit trick by another player' },
  };
  const CLEAR_SAY = { fremd: ['Hochzeit, erster Stich!', 'Marriage, first trick!'], trumpf: ['Hochzeit, Trumpfstich!', 'Marriage, trump trick!'], fehl: ['Hochzeit, Fehlstich!', 'Marriage, plain trick!'] };

  /**
   * Alle vier haben sich gemeldet. Pflichtsolo vor Solo vor Armut vor Hochzeit, bei gleichen
   * Vorbehalten gilt der weiter vorn sitzende.
   */
  function resolveBids(state, ctx) {
    const order = SEATS.map((i) => (state.first + i) % 4);
    const find = (kind) => order.find((s) => state.bids[s].startsWith(kind));
    let seat = order.find((s) => state.bids[s].startsWith('solo:') && owesSolo(state, s));
    if (seat === undefined) seat = find('solo:');
    if (seat !== undefined) startSolo(state, ctx, seat, state.bids[seat].slice(5));
    else if ((seat = find('armut')) !== undefined) {
      state.game = { type: 'armut', seat, partner: null, trumps: null };
      state.armut = { seat, cards: [], pick: trumpsOf(state, state.hands[seat]), back: [] };
      say(ctx, seat, 'announce', 'Armut!', 'Poverty!');
    } else if ((seat = find('hochzeit')) !== undefined) {
      state.game = { type: 'hochzeit', seat, partner: null, clarified: 0 };
      if (state.opt.klaerung) {
        state.game.by = state.bids[seat].slice(9) || 'fremd';
        say(ctx, seat, 'pair', ...CLEAR_SAY[state.game.by]);
      } else say(ctx, seat, 'pair', 'Hochzeit!', 'Marriage!');
    } else if (sowTime(state)) state.game = { type: 'sau', seat: null, solo: null, clarified: 0 };
    else state.game = { type: 'normal' };
    // Übergangene Vorbehalte bleiben geheim: Der Inhalt wird vergessen.
    state.bids = state.bids.map((b, s) => (b === 'gesund' || s === seat ? b : 'vorbehalt'));
    state.phase = state.armut ? 'armut-legen' : 'play';
    state.turn = state.armut ? seat : state.lead;
  }

  /* ---------------------------------------------------------------- */
  /* Armut                                                             */
  /* ---------------------------------------------------------------- */
  /** Hausregel: Zurück gehen nur Fehlkarten, solange noch drei davon da sind. */
  const keepsTrumps = (state, seat) => !!state.opt.poorPlain && state.phase === 'armut-tauschen' && state.hands[seat].filter((c) => !isTrump(c, state)).length >= 3;
  /** Karten zum Hinlegen oder Zurückgeben auswählen, immer genau drei. */
  function pickActions(state, seat, done) {
    const { pick } = state.armut;
    const fixed = state.phase === 'armut-legen' ? (c) => isTrump(c, state) : keepsTrumps(state, seat) ? (c) => isTrump(c, state) && !pick.includes(c) : () => false;   // Trümpfe gehen immer mit
    const list = sortHand(state, seat).filter((c) => !fixed(c) && (pick.length < 3 || pick.includes(c))).map((card) => ({ id: `wahl:${card}`, card, selected: pick.includes(card) }));
    if (pick.length === 3) list.push({ ...done, tone: 'gold' });
    return list;
  }

  function applyArmut(state, seat, verb, card, ctx) {
    const a = state.armut;
    if (verb === 'wahl') { a.pick = a.pick.includes(card) ? a.pick.filter((c) => c !== card) : a.pick.concat(card); return; }
    if (verb === 'hinlegen') {
      a.cards = a.pick.slice();   // liegen auf dem Tisch, zählen aber bis zum Nehmen zu seiner Hand
      a.pick = [];
      state.phase = 'armut-fragen';
      state.turn = (seat + 1) % 4;
      return;
    }
    if (verb === 'ablehnen') {
      say(ctx, seat, 'pass', 'Nein, danke', 'No, thanks');
      state.turn = (seat + 1) % 4;
      if (state.turn === a.seat) {   // Niemand nimmt: neu geben
        say(ctx, a.seat, 'slide', 'Neu geben!', 'Deal again!');
        dealAgain(state, ctx);
      }
      return;
    }
    if (verb === 'nehmen') {
      say(ctx, seat, 'pair', 'Ich nehme sie!', 'I take them!');
      state.game.partner = seat;
      state.hands[a.seat] = state.hands[a.seat].filter((c) => !a.cards.includes(c));
      state.hands[seat] = state.hands[seat].concat(a.cards);
      state.phase = 'armut-tauschen';
      return;
    }
    // zurueckgeben: Wie viele Trümpfe dabei sind, erfährt der ganze Tisch.
    a.back = a.pick.slice();
    a.pick = [];
    state.hands[seat] = state.hands[seat].filter((c) => !a.back.includes(c));
    state.hands[a.seat] = state.hands[a.seat].concat(a.back);
    const n = trumpsOf(state, a.back).length;
    state.game.trumps = n;
    say(ctx, seat, 'swap', `${cap(NUMBER[n].de)} ${n > 1 ? 'Trümpfe' : 'Trumpf'} zurück`, `${cap(NUMBER[n].en)} trump${n === 1 ? '' : 's'} back`);
    state.phase = 'play';
    state.turn = state.lead;
  }

  /* ---------------------------------------------------------------- */
  /* Karte ausspielen, Genscher                                        */
  /* ---------------------------------------------------------------- */
  function playCard(state, seat, card, ctx) {
    if (isFox(card) && state.pigs === null && pigMode(state) === 'gleich' && holdsPiglets(state, seat)) {
      state.pigs = seat;
      ctx.emit({ type: 'say', sound: 'fire', seat, text: { de: 'Schweinchen!', en: 'Piglets!' } });
    } else if (face(card) === superFace(state.opt) && state.supers === null && holdsSupers(state, seat)) {
      state.supers = seat;
      say(ctx, seat, 'fire', 'Superschweinchen!', 'Super piglets!');
    } else if (isKingD(card) && state.hypers == null && holdsHypers(state, seat)) {
      state.hypers = seat;
      say(ctx, seat, 'fire', 'Hyperschweinchen!', 'Hyper piglets!');
    }
    state.hands[seat] = state.hands[seat].filter((c) => c !== card);
    state.trick.push({ seat, card });
    state.log.push({ seat, card });
    state.turn = (seat + 1) % 4;
  }

  /** Beide Karo-Könige auf der Hand, einer davon ist gerade spielbar, und es gibt zwei Parteien zu je zwei Spielern. */
  function canSwap(state, seat) {
    const g = state.game;
    if (!state.opt.genscher || !(g.type === 'normal' || (g.type === 'hochzeit' && g.partner !== null))) return false;
    return state.hands[seat].filter(isKingD).length === 2 && playable(state, seat).some(isKingD);
  }

  /**
   * Genscher: Der Sitz behält seine Partei und holt sich mate dazu, die beiden anderen bilden die
   * Gegenseite. Re und Kontra bleiben bei ihrer Partei stehen, Absagen verfallen.
   */
  function applySwap(state, seat, mate, ctx) {
    const side = partyOf(state, seat);
    say(ctx, seat, 'swap', `Genscher: {s${mate}}!`, `Genscher: {s${mate}}!`);
    state.game = { type: 'genscher', seat, mate, side, at: state.log.length, from: state.game };
    for (const party of ['re', 'kontra']) if (state.calls[party]) state.calls[party].level = 0;
    for (const s of SEATS) if (state.last[s] !== null) state.last[s] = partyOf(state, s) === state.said[s] ? 0 : null;
    playCard(state, seat, state.hands[seat].find(isKingD), ctx);
  }

  /** Hausregel Pflichtansage: Ein erster Stich mit 30 Augen verpflichtet den Gewinner. */
  function forceCall(state, seat, ctx) {
    if (unsettled(state)) return;
    const party = partyOf(state, seat);
    const call = state.calls[party];
    if (call && call.level === 4) return;
    const level = call ? call.level + 1 : 0;
    if (call) call.level = level; else state.calls[party] = { level: 0, late: false };
    remember(state, seat, party, level);
    state.must = { seat, level };
    const text = level ? LEVELS[level].name : PARTY[party];
    say(ctx, seat, level ? 'announce' : party === 're' ? 'redouble' : 'double', `Pflicht: ${text.de}!`, `Forced: ${text.en}!`);
  }

  /** Unabhängige Kopie. Schneller als clone(); die Einträge im Verlauf ändern sich nie. */
  const copy = (state) => ({
    ...state, opt: { ...state.opt }, hands: state.hands.map((h) => h.slice()), bids: state.bids.slice(), game: state.game && { ...state.game },
    trick: state.trick.slice(), log: state.log.slice(), winners: state.winners.slice(), eyes: state.eyes.slice(), tricks: state.tricks.slice(),
    calls: { re: state.calls.re && { ...state.calls.re }, kontra: state.calls.kontra && { ...state.calls.kontra } },
    said: state.said.slice(), saidAt: state.saidAt.slice(), last: state.last.slice(), bonus: state.bonus.map((b) => ({ ...b })),
    armut: state.armut && { ...state.armut, cards: state.armut.cards.slice(), pick: state.armut.pick.slice(), back: state.armut.back.slice() },
    pflicht: state.pflicht && { ...state.pflicht, done: state.pflicht.done.slice() }, must: state.must && { ...state.must },
  });

  /** Namen einer Partei; die Oberfläche ersetzt {s0} bis {s3}. */
  const pair = (state, party) => SEATS.filter((s) => partyOf(state, s) === party).map((s) => `{s${s}}`).join(', ');

  /** Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt. */
  function tip(state, seat) {
    const { phase, game, trick } = state;
    if (phase === 'vorbehalt') {
      if (state.forced) return { de: 'Such dir den Trumpf aus, von dem du viele hohe Karten hast. Du spielst selbst aus.', en: 'Choose the trumps you hold many high cards of. You lead yourself.' };
      if (state.choosing === 'hochzeit') return { de: 'Mit „erster fremder Stich“ findest du am schnellsten einen Partner. Trumpfstich lockt jemanden mit hohen Trümpfen, Fehlstich jemanden mit einem Ass.', en: '“Any trick” finds a partner fastest. A trump trick attracts someone with high trumps, a plain trick someone with an ace.' };
      if (state.choosing) return { de: 'Ein Solo zählt dreifach und lohnt sich nur mit einem sehr starken Blatt.', en: 'A solo counts triple and is only worth it with a very strong hand.' };
      if (misdeal(state, seat)) return { de: 'Mit so einem Blatt darfst du neu geben lassen. Du musst aber nicht.', en: 'With a hand like this you may ask for a new deal, but you do not have to.' };
      if (isPoor(state, seat)) return { de: 'Armut heißt: Du legst deine Trümpfe hin. Wer sie nimmt, gibt dir drei Karten zurück und spielt mit dir.', en: 'Poverty means: you put your trumps down. Whoever takes them gives you three cards back and plays with you.' };
      if (owesSolo(state, seat)) return { de: 'Dein Pflichtsolo steht noch aus. Wart nicht zu lange, sonst musst du es in den letzten Runden mit jedem Blatt spielen.', en: 'You still owe your compulsory solo. Do not wait too long, or you will have to play it in the last deals with any hand.' };
      if (sowTime(state)) return { de: 'Sagen alle „Gesund“, wird es eine Schwarze Sau: Wer den Stich mit der zweiten Pik-Dame bekommt, spielt ab da allein.', en: 'If everybody says “healthy”, this becomes a Black Sow: whoever takes the trick with the second queen of spades plays alone from then on.' };
      return { de: 'Die zwei Spieler mit einer Kreuz-Dame bilden die Partei Re, die anderen beiden Kontra.', en: 'The two players holding a queen of clubs are the Re side, the other two are Kontra.' };
    }
    if (phase === 'armut-legen') return { de: 'Deine Trümpfe müssen alle mit. Fehlt etwas bis drei, füllst du mit Karten auf, die dir nichts nützen.', en: 'All your trumps must go. If that is fewer than three, fill up with cards you have no use for.' };
    if (phase === 'armut-fragen') return { de: 'Nimm nur an, wenn du selbst viele hohe Trümpfe hast. Ihr spielt dann zu zweit gegen die beiden anderen.', en: 'Only accept if you hold many high trumps yourself. The two of you then play against the other two.' };
    if (phase === 'armut-tauschen') return { de: 'Gib Karten zurück, mit denen du eine Farbe ganz loswirst. Asse und Trümpfe behältst du besser.', en: 'Give back cards that empty a suit completely. Aces and trumps are better kept.' };
    if (phase === 'sau') return { de: 'Zähl deine Restkarten: Nimm die Trumpfart, von der du am meisten hohe Karten hast. Was du bisher gewonnen hast, zählt mit.', en: 'Look at your remaining cards: choose the trumps you hold most high cards of. What you have won so far still counts.' };
    if (phase !== 'play') return null;
    if (state.choosing) return { de: 'Nimm jemanden, der schon viele Augen hat. Seine Stiche zählen dann für euch.', en: 'Take someone who already has many card points. Their tricks then count for the two of you.' };
    if (canPig(state, seat)) return { de: 'Du hast beide Karo-Asse. Sag jetzt Schweinchen an, nach deiner ersten Karte bleiben sie gewöhnliche Füchse.', en: 'You hold both aces of diamonds. Announce piglets now. After your first card they stay ordinary foxes.' };
    if (pigMode(state) === 'zweites' && state.pigs === null && holdsPiglets(state, seat) && !trick.length) return { de: 'Dein erstes Karo-Ass ist noch ein Fuchs. Ist der Stich vorbei, wird dein zweites zum höchsten Trumpf.', en: 'Your first ace of diamonds is still a fox. Once its trick is over, your second becomes the highest trump.' };
    if (canSwap(state, seat)) return { de: 'Du hast beide Karo-Könige. Mit „Genscher“ darfst du dir jetzt einen neuen Partner aussuchen.', en: 'You hold both kings of diamonds. With “Genscher” you may now choose a new partner.' };
    const m = mode(state);
    if (game.type === 'sau' && game.seat === null) return { de: 'Lass dir nicht den Stich mit der zweiten Pik-Dame geben. Wer ihn bekommt, spielt ab da allein gegen drei.', en: 'Do not get stuck with the trick containing the second queen of spades. Whoever takes it plays alone against three from then on.' };
    if (!trick.length) {
      if (m === 'X') return seat === game.seat ? { de: 'Im Nullsolo darfst du keinen Stich bekommen. Spiel kleine Karten aus, auf die noch jemand etwas Höheres hat.', en: 'In a null solo you must not take a trick. Lead low cards that somebody can still beat.' } : { de: `{s${game.seat}} darf keinen Stich bekommen. Spielt kleine Karten in Farben, die dort noch liegen.`, en: `{s${game.seat}} must not take a trick. Lead low cards in suits they still hold.` };
      if (game.type === 'solo' || game.type === 'sau') return seat === game.seat ? { de: 'Spiel deine höchsten Karten zuerst, solange sie sicher stechen.', en: 'Lead your highest cards first while they are safe.' } : { de: 'Ihr seid zu dritt gegen einen. Gebt euren Partnern Augen.', en: 'You are three against one. Give your partners card points.' };
      if (game.type === 'armut') return partyOf(state, seat) === 're' ? { de: 'Ihr spielt zu zweit gegen die beiden anderen. Zieh Trumpf, solange du die hohen hast.', en: 'The two of you play against the other two. Draw trumps while you hold the high ones.' } : { de: 'Einer der Gegner hat kaum Trumpf. Fehl, das er bedienen muss, bringt euch Augen.', en: 'One opponent has hardly any trumps. Plain suits they must follow bring you points.' };
      return state.winners.length < 3 ? { de: 'Asse in Kreuz, Pik und Herz früh spielen. Später sticht sie jemand mit Trumpf.', en: 'Play aces of clubs, spades and hearts early. Later someone will trump them.' } : { de: 'Achte darauf, wer wem Augen gibt. So erkennst du deinen Partner.', en: 'Watch who gives points to whom. That reveals your partner.' };
    }
    const g = group(trick[0].card, state);
    const must = state.hands[seat].some((c) => group(c, state) === g);
    if (g === 'T' && m === 'D') return { de: dullenOn(state) ? 'Trumpf von oben: Herz-10, Damen, Buben, dann Karo. Bei gleichen Karten gewinnt die erste.' : 'Trumpf von oben: Damen, Buben, dann Karo. Bei gleichen Karten gewinnt die erste.', en: dullenOn(state) ? 'Trumps from the top: ten of hearts, queens, jacks, then diamonds. Of equal cards the first wins.' : 'Trumps from the top: queens, jacks, then diamonds. Of equal cards the first wins.' };
    if (m === 'X') return seat === game.seat ? { de: 'Bleib unter der höchsten Karte im Stich. Bekommst du auch nur einen Stich, ist das Solo verloren.', en: 'Stay below the highest card in the trick. If you take a single trick, the solo is lost.' } : { de: `Spielt so niedrig, dass {s${game.seat}} den Stich nehmen muss. Ein einziger genügt euch.`, en: `Play low so that {s${game.seat}} has to take the trick. A single one is enough for you.` };
    if (!must && m === 'N') return { de: 'Ohne Trumpf kannst du hier nicht stechen. Wirf ab, was du nicht brauchst.', en: 'Without trumps you cannot win this trick. Throw away what you do not need.' };
    if (!must) return { de: 'Mit Trumpf gewinnst du den Stich, wenn niemand höher trumpft.', en: 'A trump wins the trick unless someone trumps higher.' };
    if (COURTS[m] || m === 'N') return { de: `Bedienen heißt: dieselbe Farbe legen. ${m === 'N' ? 'Trumpf gibt es nicht.' : `Trumpf sind ${trumpName(m).de}.`}`, en: `You must follow suit. ${m === 'N' ? 'There are no trumps.' : `Trumps are ${trumpName(m).en}.`}` };
    return { de: `Bedienen heißt: dieselbe Farbe legen. Damen${dullenOn(state) ? ', Buben und Herz-10' : ' und Buben'} zählen als Trumpf.`, en: `You must follow suit. Queens${dullenOn(state) ? ', jacks and the ten of hearts' : ' and jacks'} count as trumps.` };
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, card] = actionId.split(/:(.*)/);
    if (verb === 'gesund') return { de: 'ein normales Spiel ist hier das Beste', en: 'a normal game is best here' };
    if (verb === 'hochzeit') return card ? { de: 'so findest du am ehesten einen guten Partner', en: 'this is the best way to a good partner' } : { de: 'so findest du einen Partner', en: 'this finds you a partner' };
    if (verb === 'armut') return { de: 'mit so wenig Trumpf brauchst du einen starken Partner', en: 'with so few trumps you need a strong partner' };
    if (verb === 'schmeissen') return { de: 'mit diesem Blatt ist wenig zu holen', en: 'there is little to gain with this hand' };
    if (verb === 'solo') return state.phase === 'sau' || state.forced ? { de: 'dafür passen deine Karten am besten', en: 'your cards suit this best' } : owesSolo(state, seat) ? { de: 'das ist eine gute Gelegenheit für dein Pflichtsolo', en: 'this is a good chance for your compulsory solo' } : { de: 'dein Blatt ist stark genug', en: 'your hand is strong enough' };
    if (verb === 'nehmen') return { de: 'mit deinen Trümpfen reicht es für zwei', en: 'your trumps are strong enough for two' };
    if (verb === 'ablehnen') return { de: 'dein Blatt ist dafür zu schwach', en: 'your hand is too weak for this' };
    if (verb === 'wahl') return state.phase === 'armut-legen' ? { de: 'die brauchst du am wenigsten', en: 'you need it least' } : { de: 'so wirst du schwache Farben los', en: 'this clears out weak suits' };
    if (verb === 'hinlegen' || verb === 'zurueckgeben') return { de: 'die Auswahl passt', en: 'the selection is fine' };
    if (verb === 'genscher' || verb === 'partner') return { de: 'mit einem neuen Partner steht ihr besser', en: 'you are better off with a new partner' };
    if (verb === 'schweinchen') return { de: 'damit hast du die zwei höchsten Trümpfe', en: 'this gives you the two highest trumps' };
    if (verb === 'sagen') return { de: 'du stehst gut, das bringt Extrapunkte', en: 'you are doing well, this earns extra points' };
    if (verb !== 'karte') return null;
    const { trick } = state;
    if (!trick.length) {
      if (state.game.solo === 'X') return { de: 'niedrig ist hier richtig', en: 'low is right here' };
      if (!isTrump(card, state) && rank(card) === 'A') return { de: 'das Ass bringt früh sichere Augen', en: 'the ace brings safe points early' };
      return isTrump(card, state) ? { de: 'so ziehst du Trumpf', en: 'this draws trumps' } : { de: 'damit gibst du wenig preis', en: 'this gives little away' };
    }
    const all = trick.concat({ seat, card });
    const w = trickWinner(state, all);
    const pts = sum(all, (x) => eyes(x.card));
    if (state.game.type === 'sau' && state.game.seat === null && w !== seat && isBlackLady(card)) return { de: 'so bist du die Pik-Dame los', en: 'this gets rid of the queen of spades' };
    if (state.game.solo === 'X') return w === state.game.seat && w !== seat ? { de: 'so behält der Alleinspieler den Stich', en: 'this leaves the trick with the soloist' } : seat !== state.game.seat ? { de: 'hohe Karten wirst du hier gut los', en: 'a good moment to get rid of high cards' } : w === seat ? { de: 'anders geht es nicht', en: 'there is no other way' } : { de: 'damit bleibst du unter dem Stich', en: 'this keeps you below the trick' };
    if (w === seat) return trick.length === 3 ? { de: `damit holst du ${pts} Augen`, en: `this wins ${pts} card points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
    const known = publicParties(state);
    if (known[w] && known[w] === partyOf(state, seat) && eyes(card) >= 3) return { de: 'dein Partner liegt vorn, gib ihm Augen', en: 'your partner is winning, add card points' };
    return eyes(card) >= 10 ? { de: 'das könnte dein Partner sein', en: 'this could be your partner' } : { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
  }

  function gameName(g) {
    if (g.type === 'solo') return g.duty ? { de: `${SOLO_NAME[g.solo].de}, Pflichtsolo`, en: `${SOLO_NAME[g.solo].en}, compulsory` } : SOLO_NAME[g.solo];
    if (g.type === 'sau' && g.solo) return { de: `Schwarze Sau, ${SOLO_NAME[g.solo].de}`, en: `Black Sow, ${SOLO_NAME[g.solo].en}` };
    const names = { hochzeit: { de: 'Hochzeit', en: 'Marriage' }, armut: { de: 'Armut', en: 'Poverty' }, genscher: { de: 'Genscher', en: 'Genscher' }, sau: { de: 'Schwarze Sau', en: 'Black Sow' } };
    return names[g.type] || { de: 'Normalspiel', en: 'Normal game' };
  }
  /** Trumpf in Worten, für die Eckdaten. */
  const trumpName = (m) => ({ N: { de: 'keiner', en: 'none' }, Q: { de: 'nur Damen', en: 'queens only' }, J: { de: 'nur Buben', en: 'jacks only' }, K: { de: 'nur Könige', en: 'kings only' }, X: { de: 'keiner', en: 'none' }, M: { de: 'Damen und Buben', en: 'queens and jacks' }, O: { de: 'Könige, Damen und Buben', en: 'kings, queens and jacks' } }[m] || SUIT_NAMES[m]);
  /** Knöpfe für alle Soli. Die Farbsoli und die aus Hausregeln stehen in eigenen Gruppen, sonst wird die Reihe im Querformat zu lang. */
  const soloActions = (state, group_) => solosOf(state).filter((s) => !'CSHD'.includes(s)).concat(['C', 'S', 'H', 'D']).map((s) => ({ id: `solo:${s}`, label: SOLO_NAME[s], icon: COURTS[s] || s === 'X' ? undefined : s, group: 'CSHD'.includes(s) ? { de: 'Farbsolo', en: 'Suit solo' } : 'MOX'.includes(s) ? { de: 'Weitere', en: 'More' } : group_ }));

  /* ---------------------------------------------------------------- */
  /* Das Spiel zu viert                                                */
  /* ---------------------------------------------------------------- */
  const table = {
    explain,

    /** Für Tests und Werkzeuge: Abrechnung ohne Spielzustand. */
    settle,

    setup(ctx) {
      const opt = rules(ctx.options);
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck).filter((c) => opt.neunen || rank(c) !== '9'), ctx.rng);
      const first = (ctx.dealer + 1) % 4;
      const around = ctx.around || 4;   // so viele sitzen am Tisch, zu fünft setzt einer aus
      const carry = ctx.carry || {};
      ctx.emit({ type: 'deal' });
      const state = {
        dealer: ctx.dealer, first, size: cards.length / 4, around, opt, ...dealt(cards, first),
        bock: opt.bock && carry.bock ? carry.bock : 0,
        twin: opt.bocktwice && carry.twin ? carry.twin : 0,       // so viele der nächsten Bockspiele zählen vierfach
        sau: opt.schwarzesau === 'bock' && carry.sau ? carry.sau : 0,
        pflicht: null,
      };
      // Pflichtsoli brauchen Platz: mindestens zwei Runden für jeden am Tisch. Sonst ruht die Regel.
      if (opt.pflichtsolo && ctx.rounds >= 2 * around) {
        state.pflicht = { done: carry.pflicht ? carry.pflicht.slice() : [false, false, false, false], left: ctx.rounds - ctx.round + 1 };
        const open = SEATS.map((i) => (first + i) % 4).filter((s) => owesSolo(state, s));
        // Vorführung: So viele Runden übrig wie offene Pflichtsoli. Dann muss der Nächste ran, ohne Vorbehalte.
        if (open.length && state.pflicht.left <= open.length + (ctx.beside || 0)) {
          state.forced = true;
          state.choosing = 'solo';
          state.turn = open[0];
          say(ctx, open[0], 'announce', 'Mein Pflichtsolo', 'My compulsory solo');
        }
      }
      return state;
    },

    turn: (state) => (state.phase === 'end' || state.trick.length === 4 ? null : state.turn),

    auto: (state) => (state.trick.length === 4 ? { id: 'einsammeln', delay: 1300 } : null),

    legal(state, seat) {
      const back = { id: 'zurueck', label: { de: 'Zurück', en: 'Back' }, tone: 'muted' };
      if (state.phase !== 'play' && state.phase !== 'end' && seat !== state.turn) return [];
      if (state.phase === 'vorbehalt') {
        if (state.choosing === 'hochzeit') {
          const g = { de: 'Wer wird dein Partner?', en: 'Who becomes your partner?' };
          return Object.keys(CLEAR).map((k) => ({ id: `hochzeit:${k}`, label: { de: cap(CLEAR[k].de), en: cap(CLEAR[k].en) }, tone: 'gold', group: g })).concat(back);
        }
        if (state.choosing) return soloActions(state, { de: 'Welches Solo?', en: 'Which solo?' }).concat(state.forced ? [] : back);
        const both = heldQueens(state, seat) === 2;
        const poor = isPoor(state, seat);
        const out = [{ id: 'gesund', label: both && !sowTime(state) ? { de: 'Gesund (heimlich allein)', en: 'Healthy (secretly alone)' } : { de: 'Gesund', en: 'Healthy' }, tone: both || poor ? 'blue' : 'gold' }];
        if (both) out.unshift({ id: 'hochzeit', label: { de: `Vorbehalt: Hochzeit${state.opt.klaerung ? ' …' : ''}`, en: `Reservation: marriage${state.opt.klaerung ? ' …' : ''}` }, tone: 'gold' });
        if (poor) out.unshift({ id: 'armut', label: { de: 'Vorbehalt: Armut', en: 'Reservation: poverty' }, tone: 'gold' });
        const why = misdeal(state, seat);
        if (why) out.push({ id: 'schmeissen', label: { de: `Neu geben (${why.de})`, en: `Deal again (${why.en})` }, tone: 'red' });
        out.push({ id: 'solo', label: { de: 'Vorbehalt: Solo …', en: 'Reservation: solo …' }, tone: 'muted' });
        return out;
      }
      if (state.phase === 'armut-legen') return pickActions(state, seat, { id: 'hinlegen', label: { de: 'Karten hinlegen', en: 'Put the cards down' } });
      if (state.phase === 'armut-fragen') {
        return [
          { id: 'nehmen', label: { de: 'Armut nehmen', en: 'Take the poverty' }, tone: 'gold' },
          { id: 'ablehnen', label: { de: 'Nein, danke', en: 'No, thanks' }, tone: 'muted' },
        ];
      }
      if (state.phase === 'armut-tauschen') return pickActions(state, seat, { id: 'zurueckgeben', label: { de: 'Karten zurückgeben', en: 'Give the cards back' } });
      if (state.phase === 'sau') return soloActions(state, { de: 'Welches Solo?', en: 'Which solo?' });
      if (state.phase !== 'play' || state.trick.length === 4) return [];
      if (state.choosing && seat === state.turn) {
        const g = { de: 'Wer spielt ab jetzt mit dir?', en: 'Who plays with you from now on?' };
        return SEATS.filter((s) => s !== seat).map((s) => ({ id: `partner:${s}`, label: { de: `{s${s}}`, en: `{s${s}}` }, tone: 'gold', group: g })).concat(back);
      }
      const cards = seat === state.turn ? playable(state, seat).map((card) => ({ id: `karte:${card}`, card })) : [];
      if (canPig(state, seat)) cards.push({ id: 'schweinchen', label: { de: 'Schweinchen ansagen', en: 'Announce piglets' }, tone: 'green', quiet: true });
      if (seat === state.turn && canSwap(state, seat)) cards.push({ id: 'genscher', label: { de: 'Genscher …', en: 'Genscher …' }, tone: 'blue', quiet: true });
      return cards.concat(callAction(state, seat));
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');

      if (state.phase === 'vorbehalt') {
        if (actionId === 'solo' || (actionId === 'hochzeit' && state.opt.klaerung)) { state.choosing = verb; return; }
        if (actionId === 'zurueck') { state.choosing = false; return; }
        if (actionId === 'schmeissen') {
          const why = misdeal(state, seat);
          say(ctx, seat, 'slide', `Neu geben: ${why.de}`, `Deal again: ${why.en}`);
          dealAgain(state, ctx);
          return;
        }
        state.choosing = false;
        state.bids[seat] = actionId;
        if (state.forced) {
          startSolo(state, ctx, seat, arg);
          state.phase = 'play';
          state.turn = state.lead;
          return;
        }
        ctx.emit({ type: 'say', sound: actionId === 'gesund' ? 'pass' : 'announce', seat, text: actionId === 'gesund' ? { de: 'Gesund', en: 'Healthy' } : { de: 'Vorbehalt', en: 'Reservation' } });
        state.turn = (seat + 1) % 4;
        if (state.turn === state.first) resolveBids(state, ctx);
        return;
      }

      if (state.phase.startsWith('armut')) { applyArmut(state, seat, verb, arg, ctx); return; }

      if (state.phase === 'sau') {
        state.game.solo = arg;
        state.phase = 'play';
        say(ctx, seat, 'announce', SOLO_NAME[arg].de, SOLO_NAME[arg].en);
        return;
      }

      if (verb === 'schweinchen') { state.pigs = seat; say(ctx, seat, 'fire', 'Schweinchen!', 'Piglets!'); return; }
      if (verb === 'genscher') { state.choosing = 'genscher'; return; }
      if (verb === 'zurueck') { state.choosing = false; return; }
      if (verb === 'partner') { state.choosing = false; applySwap(state, seat, Number(arg), ctx); return; }

      if (verb === 'sagen') {
        const party = partyOf(state, seat);
        if (arg === 're' || arg === 'kontra') {
          state.calls[party] = { level: 0, late: state.hands[seat].length < deadline(state, 0) };
          remember(state, seat, party, 0);
          ctx.emit({ type: 'say', sound: party === 're' ? 'redouble' : 'double', seat, text: { de: `${PARTY[party].de}!`, en: `${PARTY[party].en}!` } });
        } else {
          const level = LEVELS.findIndex((l) => l && l.id === arg);
          state.calls[party].level = level;
          remember(state, seat, party, level);
          ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: `${cap(LEVELS[level].name.de)}!`, en: `${cap(LEVELS[level].name.en)}!` } });
        }
        announceBonus(state, ctx);
        return;
      }

      if (verb === 'karte') { playCard(state, seat, arg, ctx); return; }

      if (verb === 'einsammeln') {
        const { trick, game } = state;
        const winner = trickWinner(state, trick);
        const best = trick.find((x) => x.seat === winner).card;
        const gain = sum(trick, (x) => eyes(x.card));
        const led = group(trick[0].card, state);
        state.eyes[winner] += gain;
        state.tricks[winner] += 1;
        state.winners.push(winner);
        const nr = state.winners.length;
        const done = nr === state.size;

        // Sonderpunkte werden notiert. Ob sie zählen, entscheidet die Abrechnung.
        const note = (type, from) => state.bonus.push(from === undefined ? { type, seat: winner, shown: false } : { type, seat: winner, from, shown: false });
        const lost = trick.filter((x) => x.seat !== winner);
        const fox = mode(state) === 'D' && state.pigs === null;   // Schweinchen sind keine Füchse mehr
        if (gain >= 40) note('doppelkopf');
        if (fox) for (const x of lost) if (isFox(x.card)) note('fuchs', x.seat);
        if (state.opt.dullenfang) for (const x of lost) if (face(x.card) === 'HT' && isTrump(x.card, state)) note('dullenfang', x.seat);
        if (done && state.opt.karlchen && face(best) === 'CJ') note('karlchen');
        if (done && state.opt.karlchenfang) for (const x of lost) if (face(x.card) === 'CJ') note('karlchenfang', x.seat);
        if (done && state.opt.fuchsend && fox && isFox(best)) note('fuchsend');
        if (trick.every((x) => suit(x.card) === 'H' && !isTrump(x.card, state))) { state.hearts = true; if (state.opt.herzdurchlauf) note('herz'); }
        // Hausregel: Das erste Karo-Ass war noch ein Fuchs, erst das zweite wird zum Schweinchen
        if (pigMode(state) === 'zweites' && fox) for (const x of trick) if (isFox(x.card) && state.hands[x.seat].some(isFox)) { state.pigs = x.seat; say(ctx, x.seat, 'fire', 'Schweinchen!', 'Piglets!'); }

        state.trick = [];
        state.turn = winner;
        ctx.emit({ type: 'trick', seat: winner, value: gain });

        if (game.type === 'hochzeit' && !game.clarified) {
          const fits = winner !== game.seat && (!game.by || game.by === 'fremd' || (game.by === 'trumpf') === (led === 'T'));
          if (fits) {
            game.partner = winner;
            game.clarified = nr;
            ctx.emit({ type: 'say', sound: 'pair', seat: winner, text: { de: 'Wir spielen zusammen!', en: 'We are partners!' } });
          } else if (nr === (state.opt.clearBy || 3)) {
            game.clarified = nr;
            ctx.emit({ type: 'say', seat: game.seat, text: { de: 'Dann spiele ich allein!', en: 'Then I play alone!' } });
          }
        }
        if (game.type === 'sau' && game.seat === null && state.log.filter((x) => isBlackLady(x.card)).length === 2) {
          game.seat = winner;
          game.clarified = nr;
          say(ctx, winner, 'bust', 'Schwarze Sau!', 'Black Sow!');
          if (!done) state.phase = 'sau';
        }
        if (nr === 1 && gain >= 30 && state.opt.pflichtansage) forceCall(state, winner, ctx);
        if (done || (game.solo === 'X' && winner === game.seat)) state.phase = 'end';
        if (!unsettled(state)) announceBonus(state, ctx);
      }
    },

    /** Falsche Karte bei der Spielhilfe „Foul“. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'end'; } },

    result(state) {
      if (state.phase !== 'end') return null;
      const { opt } = state;
      const foul = state.foul ?? null;
      const r = summary(state);
      const { winner, items, side, value, coward, open } = foul === null ? settle(r) : fouled(state, r);
      const party = (s) => (open ? (s === foul ? 're' : 'kontra') : partyOf(state, s));
      if (open) r.solo = foul;
      const factor = r.bock ? (state.twin ? 4 : 2) : 1;
      const points = SEATS.map((s) => {
        const sign = party(s) === side ? 1 : -1;
        return sign * value * factor * (s === r.solo ? 3 : 1) || 0;
      });
      const lines = items.map((i) => ({ label: winner ? i.label : { de: `${PARTY[i.party].de}: ${i.label.de}`, en: `${PARTY[i.party].en}: ${i.label.en}` }, value: i.times ? `× ${i.times}` : i.party === side ? `+${i.value}` : `−${i.value}` }));
      if (!items.length) lines.push({ label: { de: 'Keine Punkte', en: 'No points' }, value: '0' });
      if (r.solo !== null) lines.push({ label: open ? { de: 'Zahlt an alle drei', en: 'Paid to all three' } : { de: 'Der Alleinspieler zählt dreifach', en: 'The soloist counts triple' }, value: '× 3' });
      if (r.bock) lines.push(state.twin ? { label: { de: 'Doppelte Bockrunde', en: 'Double Bock round' }, value: '× 4' } : { label: { de: 'Bockrunde', en: 'Bock round' }, value: '× 2' });

      const g = state.game;
      const notes = [];
      let title;
      if (foul !== null) {
        title = { de: `Foul: {s${foul}}`, en: `Foul: {s${foul}}` };
      } else if (!winner) {
        title = { de: `Beide Absagen verfehlt, ${r.eyes.re} zu ${r.eyes.kontra}`, en: `Both announcements failed, ${r.eyes.re} to ${r.eyes.kontra}` };
      } else if (r.solo !== null) {
        const name = g.type === 'solo' ? SOLO_NAME[g.solo] : g.type === 'sau' ? { de: 'Schwarze Sau', en: 'Black Sow' } : g.type === 'normal' ? { de: 'Stilles Solo', en: 'Silent solo' } : { de: 'Hochzeit ohne Partner', en: 'Marriage without a partner' };
        const won = winner === 're';
        if (r.nullsolo) title = won ? { de: 'Nullsolo gewonnen, kein Stich', en: 'Null solo won, not a single trick' } : { de: 'Nullsolo verloren, ein Stich ging an den Alleinspieler', en: 'Null solo lost, the soloist took a trick' };
        else title = { de: `${name.de} ${won ? 'gewonnen' : 'verloren'} mit ${r.eyes.re} zu ${r.eyes.kontra}`, en: `${name.en} ${won ? 'won' : 'lost'}, ${r.eyes.re} to ${r.eyes.kontra}` };
      } else {
        notes.push({ de: `Re: ${pair(state, 're')}. Kontra: ${pair(state, 'kontra')}.`, en: `Re: ${pair(state, 're')}. Kontra: ${pair(state, 'kontra')}.` });
        title = { de: `${PARTY[winner].de} gewinnt mit ${r.eyes[winner]} zu ${r.eyes[other(winner)]}`, en: `${PARTY[winner].en} wins, ${r.eyes[winner]} to ${r.eyes[other(winner)]}` };
        if (coward) {
          title = { de: `Feigheit! ${PARTY[coward].de} verliert trotz ${r.eyes[coward]} zu ${r.eyes[winner]}`, en: `Cowardice! ${PARTY[coward].en} loses despite ${r.eyes[coward]} to ${r.eyes[winner]}` };
          notes.push({ de: `${PARTY[coward].de} hat viel höher gewonnen als angesagt. Nach der Hausregel „Feigheit“ gehen die Punkte an die Gegner.`, en: `${PARTY[coward].en} won by far more than announced. Under the “cowardice” house rule the points go to the other side.` });
        }
      }
      const out = {
        points,
        winners: winner ? SEATS.filter((s) => party(s) === winner) : [],
        title, lines, notes,
        total: String(value * factor * (r.solo !== null ? 3 : 1)).replace('-', '−'),
      };

      /* Besondere Erfolge (paket.json, feats) */
      if (foul === null) {
        const has = (type, s) => state.bonus.some((b) => b.type === type && b.seat === s);
        const feats = SEATS.map((s) => [has('doppelkopf', s) && 'doppelkopf', has('karlchen', s) && 'karlchen', s === r.solo && winner === 're' && 'solo', state.bonus.some((b) => b.type === 'fuchs' && b.seat === s && partyOf(state, b.from) !== partyOf(state, s)) && 'fuchs', winner && !r.nullsolo && party(s) === winner && r.eyes[other(winner)] < 60 && 'keine60'].filter(Boolean));
        if (feats.some((f) => f.length)) out.feats = feats;
      }

      /* Was in die nächste Runde mitgeht */
      const carry = {};
      if (opt.bock) {
        const lostCall = ['re', 'kontra'].some((p) => state.calls[p] && winner !== p);
        const trigger = foul === null && r.solo !== null ? !!opt.bocksolo && winner === 'kontra' : foul === null && ((opt.bockherz && state.hearts) || (opt.bocknull && value === 0) || (opt.bock120 && r.eyes.re === 120) || (opt.bockansage && lostCall));
        let left = Math.max(0, state.bock - 1);
        let twin = Math.max(0, (state.twin || 0) - 1);
        if (trigger && opt.bocktwice) {
          // Die neue Runde legt sich über die laufende: Was schon doppelt zählt, zählt vierfach, mehr gibt es nicht. Der Rest hängt sich hinten an.
          const over = Math.min(twin, state.around);
          twin = Math.max(twin, Math.min(left, state.around));
          left = Math.max(left, state.around) + over;
        } else if (trigger) left += state.around;
        if (twin) carry.twin = twin;
        if (trigger) lines.push({ label: { de: 'Die nächsten Spiele zählen doppelt', en: 'The next deals count double' }, value: `${left}` });
        if (left) carry.bock = left;
        if (opt.schwarzesau === 'bock') {
          // Nach dem letzten Bockspiel kommt eine Runde Schwarze Sau. Solange Bock läuft, wartet sie.
          const sau = state.bock ? (left ? state.sau : state.around) : Math.max(0, state.sau - 1);
          if (sau) carry.sau = sau;
        }
      }
      if (state.pflicht) {
        carry.pflicht = state.pflicht.done.map((d, s) => d || (!!g.duty && g.seat === s));
        // Wer sein Pflichtsolo freiwillig spielt, nimmt niemandem das Ausspielen weg: Derselbe gibt noch einmal.
        if (g.duty && !state.forced) out.nextDealer = state.dealer;
      }
      if (opt.bock || state.pflicht) out.carry = Object.keys(carry).length ? carry : null;
      return out;
    },

    view(state, seat) {
      const { phase, game, trick, calls } = state;
      const active = table.turn(state);
      const me = seat >= 0 && seat === active;
      const known = publicParties(state);
      const all = known.every(Boolean);
      const alone = game ? publicSoloist(state) : null;
      const own = seat >= 0 ? partyOf(state, seat) : null;
      const both = seat >= 0 && heldQueens(state, seat) === 2;
      const secret = both && game && game.type === 'normal';
      const a = state.armut;
      const clearBy = state.opt.clearBy || 3;
      const laid = phase === 'armut-fragen' ? a.cards : [];   // liegen in der Mitte, nicht mehr im Blatt
      const count = (s) => state.hands[s].length - (a && s === a.seat ? laid.length : 0);
      const waiting = game && unsettled(state);

      /* Neue Karten nach der Armut kennzeichnen, bis die erste eigene Karte gespielt ist */
      const fresh = !a || seat < 0 || played(state, seat, () => true) ? [] : seat === game.partner ? a.cards : seat === a.seat ? a.back : [];
      const note = (c) => (phase === 'armut-legen' && a.pick.includes(c) && isTrump(c, state) ? { mark: '!' } : fresh.includes(c) ? { mark: { de: 'neu', en: 'new' } } : undefined);

      const zones = SEATS.map((s) => ({
        id: `hand${s}`, kind: 'hand', owner: s,
        cards: s === seat ? sortHand(state, s).filter((c) => !laid.includes(c)).map((c) => show(c, note(c))) : kit.hide(count(s), `h${s}-`),
      }));
      if (laid.length) zones.push({ id: 'armut', kind: 'row', label: { de: 'Armut', en: 'Poverty' }, cards: seat === a.seat ? laid.map((c) => show(c)) : kit.hide(laid.length, 'armut-') });
      zones.push({ id: 'stich', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });

      /* Hinweiszeile */
      let prompt;
      if (phase === 'vorbehalt') {
        if (state.forced) prompt = me ? { de: 'Dein Pflichtsolo ist dran. Was soll Trumpf sein?', en: 'Your compulsory solo is due. What should be trumps?' } : { de: `Pflichtsolo: {s${active}} wählt den Trumpf`, en: `Compulsory solo: {s${active}} chooses the trumps` };
        else if (!me) prompt = { de: `{s${active}} prüft das Blatt`, en: `{s${active}} checks their hand` };
        else if (state.choosing === 'hochzeit') prompt = { de: 'Hochzeit: Welcher Stich soll den Partner bestimmen? Er muss unter den ersten ' + NUMBER[clearBy].de + ' sein', en: 'Marriage: which trick decides your partner? It must be one of the first ' + NUMBER[clearBy].en };
        else if (state.choosing) prompt = { de: 'Im Solo spielst du allein gegen drei. Was soll Trumpf sein?', en: 'In a solo you play alone against three. What should be trumps?' };
        else if (misdeal(state, seat) && isPoor(state, seat)) prompt = { de: 'Ein mageres Blatt. Du kannst Armut anmelden oder neu geben lassen', en: 'A poor hand. You can announce poverty or ask for a new deal' };
        else if (misdeal(state, seat)) prompt = { de: 'Ein mageres Blatt. Du darfst neu geben lassen', en: 'A poor hand. You may ask for a new deal' };
        else if (isPoor(state, seat)) prompt = { de: 'Höchstens drei Trümpfe: Du kannst Armut anmelden', en: 'Three trumps at most: you can announce poverty' };
        else if (sowTime(state) && !both) prompt = { de: 'Sagen alle „Gesund“, wird es eine Schwarze Sau', en: 'If everybody says “healthy”, this becomes a Black Sow' };
        else if (both) prompt = { de: 'Beide Kreuz-Damen! Sag Hochzeit an und finde einen Partner', en: 'Both queens of clubs! Announce a marriage and find a partner' };
        else if (own === 're') prompt = { de: 'Du hast eine Kreuz-Dame und bist Re. Ohne Solo sagst du „Gesund“', en: 'You hold a queen of clubs, so you are Re. Without a solo, say “healthy”' };
        else prompt = { de: 'Du hast keine Kreuz-Dame und bist Kontra. Ohne Solo sagst du „Gesund“', en: 'You hold no queen of clubs, so you are Kontra. Without a solo, say “healthy”' };
      } else if (phase === 'armut-legen') {
        const n = me ? trumpsOf(state, state.hands[seat]).length : 0;
        const more = 3 - n;
        if (!me) prompt = { de: `Armut: {s${active}} legt drei Karten hin`, en: `Poverty: {s${active}} puts three cards down` };
        else if (!more) prompt = { de: 'Leg deine drei Trümpfe verdeckt hin', en: 'Put your three trumps down, face down' };
        else if (n) prompt = { de: `${n === 1 ? 'Dein Trumpf geht' : 'Deine zwei Trümpfe gehen'} mit. Wähl noch ${more === 1 ? 'eine Karte' : 'zwei Karten'} dazu`, en: `Your ${n === 1 ? 'trump goes' : 'two trumps go'} along. Add ${more === 1 ? 'one more card' : 'two more cards'}` };
        else prompt = { de: 'Du hast keinen Trumpf. Wähl drei Karten zum Hinlegen', en: 'You have no trumps. Choose three cards to put down' };
      } else if (phase === 'armut-fragen') {
        if (me) prompt = { de: `Armut: {s${a.seat}} bietet drei verdeckte Karten an. Nimmst du sie, spielt ihr zusammen`, en: `Poverty: {s${a.seat}} offers three hidden cards. Take them and you play together` };
        else prompt = { de: `Armut: {s${active}} überlegt, ob es passt`, en: `Poverty: {s${active}} thinks it over` };
      } else if (phase === 'armut-tauschen') {
        prompt = me ? { de: `Gib drei Karten an {s${a.seat}} zurück (${a.pick.length} von 3 gewählt)`, en: `Give three cards back to {s${a.seat}} (${a.pick.length} of 3 chosen)` } : { de: `{s${active}} nimmt die Armut und gibt drei Karten zurück`, en: `{s${active}} takes the poverty and gives three cards back` };
      } else if (phase === 'sau') {
        prompt = me ? { de: 'Du hast die zweite Pik-Dame und spielst ab jetzt allein. Was soll Trumpf sein?', en: 'You took the second queen of spades and now play alone. What should be trumps?' } : { de: `Schwarze Sau: {s${active}} spielt jetzt allein und wählt den Trumpf`, en: `Black Sow: {s${active}} now plays alone and chooses the trumps` };
      } else if (phase === 'end') prompt = { de: 'Spiel beendet', en: 'Deal over' };
      else if (trick.length === 4) {
        const w = trickWinner(state, trick);
        const gain = sum(trick, (x) => eyes(x.card));
        prompt = w === seat ? { de: `Dein Stich mit ${gain} Augen`, en: `Your trick, ${gain} points` } : { de: `Stich für {s${w}}: ${gain} Augen`, en: `{s${w}} takes the trick, ${gain} points` };
      } else if (me && state.choosing) {
        prompt = { de: 'Genscher: Dein erster Karo-König fällt, und du suchst dir einen neuen Partner', en: 'Genscher: your first king of diamonds is played and you choose a new partner' };
      } else if (me && trick.length) {
        const g = group(trick[0].card, state);
        const must = state.hands[seat].some((c) => group(c, state) === g);
        const what = g === 'T' ? { de: 'Trumpf', en: 'trumps' } : { de: SUIT_NAMES[g].de, en: SUIT_NAMES[g].en.toLowerCase() };
        const canRuff = g !== 'T' && state.hands[seat].some((c) => isTrump(c, state));
        if (must) prompt = { de: `Du bist dran: ${what.de} bedienen`, en: `Your turn: follow ${what.en}` };
        else if (canRuff) prompt = { de: `Kein ${what.de}: Stich mit Trumpf oder wirf ab`, en: `No ${what.en}: take it with a trump or discard` };
        else prompt = { de: `Kein ${what.de}: Du darfst jede Karte spielen`, en: `No ${what.en}: play any card` };
      } else if (me && game.solo === 'X') {
        prompt = seat === game.seat ? { de: 'Du spielst aus. Kein Stich darf an dich gehen', en: 'You lead. No trick may go to you' } : { de: `Du spielst aus. {s${game.seat}} soll einen Stich bekommen`, en: `You lead. Make {s${game.seat}} take a trick` };
      } else if (me) {
        const ace = state.winners.length < 3 && mode(state) === 'D' && state.hands[seat].some((c) => rank(c) === 'A' && !isTrump(c, state));
        if (state.must && state.must.seat === seat && state.winners.length === 1) {
          const call = state.must.level ? LEVELS[state.must.level].name : PARTY[own];
          prompt = { de: `Mindestens 30 Augen im ersten Stich: Du musstest „${call.de}“ ansagen. Du spielst aus`, en: `At least 30 points in the first trick: you had to announce “${call.en}”. You lead` };
        } else prompt = ace ? { de: 'Du spielst aus. Ein Ass in Kreuz, Pik oder Herz ist oft ein guter Anfang', en: 'You lead. An ace of clubs, spades or hearts is often a good start' } : { de: 'Du spielst aus', en: 'You lead' };
      } else if (seat >= 0 && nextCall(state, seat) !== null) prompt = { de: `{s${active}} ist dran. Ansagen darfst du trotzdem`, en: `{s${active}} to play. You may still announce` };
      else prompt = { de: `{s${active}} ist dran`, en: `{s${active}} to play` };
      if (phase === 'play' && game.type === 'hochzeit' && !game.clarified && me && !trick.length) {
        const what = game.by === 'trumpf' ? { de: 'Trumpfstich', en: 'trump trick' } : game.by === 'fehl' ? { de: 'Fehlstich', en: 'plain-suit trick' } : null;
        if (what) prompt = seat === game.seat ? { de: `Du spielst aus. Partner wird, wer dir zuerst einen ${what.de} abnimmt`, en: `You lead. The first to take a ${what.en} from you becomes your partner` } : { de: `Du spielst aus. Wer den ersten fremden ${what.de} gewinnt, wird Partner der Hochzeit`, en: `You lead. The first other player to win a ${what.en} joins the marriage` };
        else prompt = seat === game.seat
          ? { de: 'Du spielst aus. Wer dir den Stich abnimmt, wird dein Partner', en: 'You lead. Whoever takes the trick from you becomes your partner' }
          : { de: 'Du spielst aus. Gewinnst du den Stich, wirst du Partner der Hochzeit', en: 'You lead. Win the trick and you join the marriage' };
      }

      /* Sitze */
      const seats = SEATS.map((s) => {
        const badges = [];
        if (phase === 'vorbehalt') {
          if (state.bids[s]) badges.push(state.bids[s] === 'gesund' ? { text: { de: 'Gesund', en: 'Healthy' }, tone: 'muted' } : { text: { de: 'Vorbehalt', en: 'Reservation' }, tone: 'gold' });
        } else {
          if (game.type === 'solo' && s === game.seat) badges.push({ text: SOLO_NAME[game.solo], tone: 'gold' });
          if (game.type === 'hochzeit' && s === game.seat) badges.push({ text: { de: 'Hochzeit', en: 'Marriage' }, tone: 'gold' });
          if (game.type === 'armut' && s === game.seat) badges.push({ text: { de: 'Armut', en: 'Poverty' }, tone: 'gold' });
          if (game.type === 'sau' && s === game.seat) badges.push({ text: game.solo ? SOLO_NAME[game.solo] : { de: 'Schwarze Sau', en: 'Black Sow' }, tone: 'gold' });
          if (game.type === 'genscher' && s === game.seat) badges.push({ text: { de: 'Genscher', en: 'Genscher' }, tone: 'gold' });
          if (game.type === 'normal' && s === alone) badges.push({ text: { de: 'Stilles Solo', en: 'Silent solo' }, tone: 'gold' });
          if (known[s]) badges.push({ text: PARTY[known[s]], tone: known[s] === 're' ? 'gold' : 'blue' });
          else if (s === seat && own) badges.push({ text: { de: `Du bist ${PARTY[own].de}`, en: `You are ${PARTY[own].en}` }, tone: own === 're' ? 'gold' : 'blue' });
          if (state.last[s] !== null) {
            const l = state.last[s];
            badges.push({ text: l === 0 ? { de: `Sagt ${PARTY[state.said[s]].de}`, en: `Says ${PARTY[state.said[s]].en}` } : { de: `Sagt ${LEVELS[l].name.de}`, en: `Says ${LEVELS[l].name.en}` }, tone: 'red' });
          }
          if (state.pigs === s) badges.push({ text: { de: 'Schweinchen', en: 'Piglets' }, tone: 'green' });
          if (state.supers === s) badges.push({ text: { de: 'Superschweinchen', en: 'Super piglets' }, tone: 'green' });
          if (state.hypers === s) badges.push({ text: { de: 'Hyperschweinchen', en: 'Hyper piglets' }, tone: 'green' });
        }
        return { cards: count(s), tricks: state.tricks[s], points: state.eyes[s], badges };
      });

      /* Eckdaten */
      const facts = [];
      if (game) {
        facts.push({ label: { de: 'Spiel', en: 'Game' }, value: gameName(game) });
        const m = mode(state);
        if (phase !== 'sau') facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, value: trumpName(m), ...(COURTS[m] ? {} : { icon: m === 'X' ? 'N' : m }) });
      }
      const open = SEATS.filter((s) => owesSolo(state, s));
      if (open.length) facts.push({ label: { de: 'Pflichtsolo offen', en: 'Solo still due' }, value: open.map((s) => `{s${s}}`).join(', ') });
      else if (state.opt.pflichtsolo && !state.pflicht) facts.push({ label: { de: 'Pflichtsolo', en: 'Compulsory solo' }, value: { de: `erst ab ${2 * state.around} Runden`, en: `needs ${2 * state.around} deals` } });
      if (seat >= 0 && !(waiting && game.type !== 'hochzeit') && !(phase === 'vorbehalt' && (state.forced || sowTime(state)))) {
        const team = own === null ? { de: 'noch offen', en: 'still open' }
          : secret ? { de: 'Re, allein', en: 'Re, alone' }
            : own === 're' && (!game || game.type === 'normal') ? { de: 'Re (Kreuz-Dame)', en: 'Re (queen of clubs)' } : PARTY[own];
        facts.push({ label: { de: 'Deine Partei', en: 'Your side' }, value: team });
      }
      if (game && game.type === 'hochzeit' && !game.clarified) facts.push({ label: { de: 'Partner', en: 'Partner' }, value: game.by ? { de: `${CLEAR[game.by].de}, Stich 1 bis ${clearBy}`, en: `${CLEAR[game.by].en}, tricks 1 to ${clearBy}` } : { de: `wird in Stich 1 bis ${clearBy} gefunden`, en: `found in tricks 1 to ${clearBy}` } });
      if (game && game.type === 'sau' && game.seat === null) {
        const n = state.log.filter((x) => isBlackLady(x.card)).length;
        facts.push({ label: { de: 'Pik-Damen gespielt', en: 'Queens of spades played' }, value: { de: `${n} von 2`, en: `${n} of 2` } });
      }
      if (game && game.type === 'armut' && game.trumps !== null) facts.push({ label: { de: 'Zurückgegeben', en: 'Given back' }, value: { de: `${NUMBER[game.trumps].de} ${game.trumps > 1 ? 'Trümpfe' : 'Trumpf'}`, en: `${NUMBER[game.trumps].en} trump${game.trumps === 1 ? '' : 's'}` } });
      if (game && game.type === 'genscher') facts.push({ label: { de: 'Genscher', en: 'Genscher' }, value: `{s${game.seat}}, {s${game.mate}}` });
      for (const party of ['re', 'kontra']) {
        const c = calls[party];
        if (c) facts.push({ label: { de: `${PARTY[party].de} sagt`, en: `${PARTY[party].en} says` }, value: c.level ? { de: `${PARTY[party].de}, ${LEVELS[c.level].name.de}`, en: `${PARTY[party].en}, ${LEVELS[c.level].name.en}` } : PARTY[party] });
      }
      if (seat >= 0 && state.pigs === null && holdsPiglets(state, seat)) {
        const late = pigMode(state) === 'zweites';
        if (pigMode(state) === 'gleich') facts.push({ label: { de: 'Schweinchen', en: 'Piglets' }, value: { de: 'Deine Karo-Asse sind die höchsten Trümpfe', en: 'Your aces of diamonds are the highest trumps' } });
        else if (late || canPig(state, seat) || phase === 'vorbehalt') facts.push({ label: { de: 'Schweinchen', en: 'Piglets' }, value: late ? { de: 'dein zweites Karo-Ass', en: 'your second ace of diamonds' } : phase === 'play' ? { de: 'jetzt ansagen', en: 'announce now' } : { de: 'du hast beide', en: 'you hold both' } });
      }
      if (seat >= 0 && holdsSupers(state, seat)) facts.push({ label: { de: 'Superschweinchen', en: 'Super piglets' }, value: { de: `Deine Karo-${state.opt.neunen ? 'Neunen' : 'Zehnen'} stechen jetzt alles`, en: `Your ${state.opt.neunen ? 'nines' : 'tens'} of diamonds now beat everything` } });
      if (seat >= 0 && holdsHypers(state, seat)) facts.push({ label: { de: 'Hyperschweinchen', en: 'Hyper piglets' }, value: { de: 'deine Karo-Könige', en: 'your kings of diamonds' } });
      if (state.bock) facts.push({ label: { de: 'Bockrunde', en: 'Bock round' }, value: state.twin ? { de: `noch ${state.bock}, jetzt × 4`, en: `${state.bock} left, now × 4` } : { de: `noch ${state.bock}`, en: `${state.bock} left` } });
      if (state.sau) facts.push({ label: { de: 'Schwarze Sau', en: 'Black Sow' }, value: state.bock ? { de: 'nach der Bockrunde', en: 'after the Bock round' } : { de: `noch ${state.sau}`, en: `${state.sau} left` } });

      /* Was das Spiel nach heutigem Stand mindestens wert ist */
      let score = null;
      if (game) {
        const twice = state.opt.verdoppeln;
        const said = ['re', 'kontra'].filter((p) => calls[p]).length;
        const left = 1 + sum(['re', 'kontra'], (p) => (calls[p] ? (twice ? 0 : state.opt.callWorth ?? 2) + calls[p].level : 0)) + (game.solo === 'X' ? NULL_WORTH - 1 : 0);
        const triple = alone !== null || secret || game.type === 'sau';   // Am Ende der Schwarzen Sau steht immer ein Alleinspieler
        const right = (triple ? 3 : 1) * (state.bock ? (state.twin ? 4 : 2) : 1) * (twice ? 2 ** said : 1);
        score = {
          left, right, op: '×', total: left * right,
          leftLabel: { de: 'Spielpunkte', en: 'Game points' },
          rightLabel: twice && said ? { de: 'Faktor', en: 'Factor' } : triple ? (state.bock ? { de: 'Solo und Bock', en: 'Solo and Bock' } : { de: 'Solo', en: 'Solo' }) : state.bock ? { de: 'Bock', en: 'Bock' } : { de: 'Faktor', en: 'Factor' },
        };
      }

      /* Augen der Parteien erst, wenn alle Parteien offen liegen */
      const meters = !game || !all || game.solo === 'X' ? [] : ['re', 'kontra'].map((p) => ({
        label: { de: `Augen ${PARTY[p].de}`, en: `${PARTY[p].en} points` },
        value: sum(SEATS, (s) => (known[s] === p ? state.eyes[s] : 0)), max: 240, goal: goal(calls, p),
      }));

      const n = state.winners.length;
      return {
        phase, prompt, tip: me ? tip(state, seat) : null, seats, zones, facts, score, meters,
        ...(phase === 'armut-tauschen' && me && keepsTrumps(state, seat) ? { why: Object.fromEntries(trumpsOf(state, state.hands[seat]).map((c) => [c, { de: 'Trümpfe dürfen nicht zurück', en: 'Trumps may not go back' }])) } : {}),
        ...(phase === 'armut-legen' && me ? { why: Object.fromEntries(trumpsOf(state, state.hands[seat]).map((c) => [c, { de: 'Deine Trümpfe gehen immer mit', en: 'Your trumps always go along' }])) } : {}),
        lastTrick: n ? { winner: state.winners[n - 1], cards: state.log.slice((n - 1) * 4, n * 4).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    /**
     * Verteilt alles, was seat nicht sehen kann, neu. Berücksichtigt nicht bediente
     * Farben, Ansagen, Hochzeit, Schweinchen, die Karten einer Armut und die Kreuz-Damen.
     * Ein stilles Solo bleibt möglich, kommt aber nur so selten vor wie am echten Tisch.
     */
    determinize(state, seat, rng) {
      const s = copy(state);
      if (s.phase === 'end') return s;
      const g = s.game;
      const base = g && g.from ? g.from : g;   // vor einem Genscher
      const others = SEATS.filter((x) => x !== seat);
      const plain = { ...s, game: null };
      // Nach der Schwarzen Sau wechselt die Trumpfart: Was vorher nicht bedient wurde, gilt nach der alten.
      const turned = g && g.type === 'sau' && g.solo ? g.clarified * 4 : 0;
      const before = turned ? voids({ ...plain, log: s.log.slice(0, turned) }) : null;
      const gone = g ? voids(turned ? { ...s, log: s.log.slice(turned) } : s) : [{}, {}, {}, {}];
      const known = g && g.type === 'genscher' && base.type === 'normal' ? queenParties(s, s.said.map((p, x) => (x === g.seat ? g.side : p && s.saidAt[x] <= g.at ? p : null))) : publicParties(s);
      const normal = !!base && base.type === 'normal';
      const pool = [];
      for (const o of others) pool.push(...s.hands[o]);
      if (others.includes(s.turn)) s.choosing = s.forced ? 'solo' : false;

      // Wer darf welche Karte haben?
      const noFox = {};
      if (g && s.opt.schweinchen && mode(s) === 'D' && s.pigs === null) {
        const first = s.log.findIndex((x) => isFox(x.card));
        // Mit Ansagepflicht sagt ein einzelnes Karo-Ass nichts aus. Wird erst das zweite zum Schweinchen, zeigt es sich nach dem Stich.
        if (first >= 0 && (pigMode(s) === 'gleich' || (pigMode(s) === 'zweites' && first < s.winners.length * 4))) noFox[s.log[first].seat] = true;
      }
      // Wer nach der Ansage der Schweinchen eine einzelne Karo-Neun legt, hatte nur die eine.
      const isSuper = (c) => face(c) === superFace(s.opt);
      const noSuper = {};
      if (g && s.opt.superschweinchen && s.pigs !== null && s.supers === null) {
        let from = s.log.findIndex((x) => isFox(x.card));
        if (pigMode(s) === 'zweites') from += 3 - (from % 4);   // zum Schweinchen wird das zweite erst nach dem Stich
        const first = s.log.findIndex((x) => isSuper(x.card));
        if (first > from) noSuper[s.log[first].seat] = true;
      }
      const noHyper = {};
      if (g && s.opt.hyperschweinchen && s.supers !== null && s.hypers == null) {
        const from = s.log.findIndex((x) => isSuper(x.card) && x.seat === s.supers);
        const first = s.log.findIndex((x) => isKingD(x.card));
        if (first > from) noHyper[s.log[first].seat] = true;
      }
      const noQueen = {};
      if (normal) for (const o of others) if (known[o] === 'kontra') noQueen[o] = true;
      const allowed = (card, o) => !(g && gone[o][group(card, s)]) && !(before && before[o][group(card, plain)]) && !(noQueen[o] && isQueen(card)) && !(noFox[o] && isFox(card)) && !(noSuper[o] && isSuper(card)) && !(noHyper[o] && isKingD(card));

      // Karten, deren Besitzer seat kennt: angesagte Schweinchen, der zweite Karo-König nach einem Genscher, getauschte Armutskarten
      const sure = new Map();
      if (s.pigs !== null && s.pigs !== seat) for (const c of pool) if (isFox(c)) sure.set(c, s.pigs);
      if (s.supers !== null && s.supers !== seat) for (const c of pool) if (isSuper(c)) sure.set(c, s.supers);
      if (s.hypers != null && s.hypers !== seat) for (const c of pool) if (isKingD(c)) sure.set(c, s.hypers);
      if (g && g.type === 'genscher' && g.seat !== seat) for (const c of pool) if (isKingD(c)) sure.set(c, g.seat);
      const a = s.armut;
      const poor = a && a.seat !== seat ? a.seat : null;
      if (a) {
        const insider = seat === a.seat || seat === g.partner;
        if (insider) for (const c of pool) { if (a.back.includes(c)) sure.set(c, a.seat); else if (g.partner !== null && a.cards.includes(c)) sure.set(c, g.partner); }
        if (seat !== g.partner && s.phase === 'armut-tauschen') a.pick = [];
        if (!insider) { a.back = []; if (g.partner !== null) a.cards = []; }
      }

      // Geheime Vorbehalte neu auswürfeln; wer Hochzeit meldet, hat beide Kreuz-Damen.
      const isLady = a ? () => false : isQueen;   // in der Armut verraten die Kreuz-Damen nichts
      const queens = pool.filter(isLady);
      let bride = null;
      if (!g) {
        for (const o of others) {
          if (!s.bids[o] || s.bids[o] === 'gesund') continue;
          if (queens.length === 2 && bride === null && rng() < 0.8) { bride = o; s.bids[o] = 'hochzeit'; } else s.bids[o] = `solo:${solosOf(s)[Math.floor(rng() * solosOf(s).length)]}`;
        }
      } else if (base.type === 'hochzeit' && base.seat !== seat) bride = base.seat;
      else if (g.type === 'solo' && !g.duty && !s.opt.armut) {
        // Ein Vorbehalt vor dem Alleinspieler war kein Solo, also eine Hochzeit.
        for (let i = 0; i < 4 && bride === null; i++) {
          const o = (s.first + i) % 4;
          if (o === g.seat) break;
          if (o !== seat && s.bids[o] === 'vorbehalt') bride = o;
        }
      }

      const room = {};
      for (const o of others) room[o] = s.hands[o].length;

      // Mögliche Plätze der Kreuz-Damen, nach Wahrscheinlichkeit gewichtet
      const had = SEATS.map((x) => played(s, x, isQueen));
      const plans = [];
      const weigh = (plan) => {
        const n = {};
        let w = 1;
        for (const o of plan) {
          n[o] = (n[o] || 0) + 1;
          w *= room[o] - n[o] + 1;
          if (w <= 0) return;
        }
        for (const o of others) {
          const total = had[o] + (n[o] || 0);
          if (bride !== null) { if (o === bride && total < 2) return; continue; }
          if (normal) {
            if (known[o] === 're' && total === 0) return;
            if (total === 2) w *= 0.05;
          } else if (g && g.type === 'sau' && total === 2) w *= 0.05;   // hätte wohl Hochzeit gesagt
        }
        plans.push({ plan, w });
      };
      const spots = queens.map((q) => others.filter((o) => allowed(q, o)));
      if (queens.length === 0) weigh([]);
      else if (queens.length === 1) for (const x of spots[0]) weigh([x]);
      else for (const x of spots[0]) for (const y of spots[1]) weigh([x, y]);

      const rest = kit.shuffle(pool.filter((c) => !isLady(c) && !sure.has(c)), rng);

      /*
       * Armut: Wie viele Trümpfe der Arme hat, ist bekannt (nach dem Tausch genau, vorher
       * höchstens drei). Sie werden zuerst ausgesucht, alle anderen Trümpfe sitzen woanders.
       */
      const own = new Set();
      const choosePoor = () => {
        own.clear();
        if (poor === null || !g) return;
        const trumps = rest.filter((c) => isTrump(c, s));
        let n;
        if (g.partner === null) { const x = rng(); n = x < 0.75 ? 3 : x < 0.95 ? 2 : 1; } else if (seat === g.partner) n = 0;   // was er zurückgab, steht schon in sure
        else if (g.trumps === null) n = 0;
        else n = g.trumps - played(s, poor, (c) => isTrump(c, s)) - [...sure].filter(([, o]) => o === poor).length;
        const mix = kit.shuffle(trumps.filter((c) => allowed(c, poor)), rng);
        for (const c of mix.slice(0, Math.max(0, n))) own.add(c);
      };
      const may = (c, o) => allowed(c, o) && (poor === null || !g || !isTrump(c, s) || (o === poor) === own.has(c));

      if (poor !== null && g) for (let i = 1; i < 30; i++) plans.push(plans[0]);   // mehrere Versuche mit anderer Auswahl
      while (plans.length) {
        let x = rng() * sum(plans, (p) => p.w);
        let i = 0;
        while (i < plans.length - 1 && (x -= plans[i].w) > 0) i++;
        const { plan } = plans.splice(i, 1)[0];
        choosePoor();
        const options = new Map(rest.map((c) => [c, others.filter((o) => may(c, o))]));
        rest.sort((p, q) => options.get(p).length - options.get(q).length);
        const hands = {};
        for (const o of others) hands[o] = [];
        const fixed = new Set();
        queens.forEach((q, k) => { hands[plan[k]].push(q); fixed.add(q); });
        for (const [c, o] of sure) { hands[o].push(c); fixed.add(c); }
        if (others.some((o) => hands[o].length > room[o])) continue;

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
              if (fixed.has(c) || !options.get(c).some((q) => q !== o)) continue;
              hands[o].splice(k, 1);
              hands[o].push(card);
              if (place(c, seen.concat(o))) return true;
              hands[o].splice(hands[o].indexOf(card), 1);
              hands[o].splice(k, 0, c);
            }
          }
          return false;
        };
        if (rest.every((c) => place(c, []))) {
          for (const o of others) s.hands[o] = hands[o];
          if (poor !== null && g && g.partner === null) {
            // Auch die hingelegten Karten sind verdeckt: alle Trümpfe des neuen Blatts, dazu irgendein Fehl
            const trumps = trumpsOf(s, hands[poor]);
            const picked = trumps.concat(kit.shuffle(hands[poor].filter((c) => !trumps.includes(c)), rng)).slice(0, 3);
            if (s.phase === 'armut-legen') a.pick = trumps; else a.cards = picked;
          }
          return s;
        }
      }
      // Kommt nicht vor, solange die Annahmen oben zur Wirklichkeit passen (siehe Tests).
      // Wenn doch, dann lieber eine unpassende Verteilung als die echte.
      s.loose = true;
      const mixed = kit.shuffle(pool, rng);
      for (const o of others) s.hands[o] = mixed.splice(0, room[o]);
      if (a && g.partner === null && poor !== null) { a.pick = []; a.cards = a.cards.length ? s.hands[poor].slice(0, 3) : []; }
      return s;
    },
  };

  /* ---------------------------------------------------------------- */
  /* Zu fünft: Der Geber setzt aus, die vier anderen spielen.           */
  /* state = { sits: [Sitz 0 bis 3 innen], out, inner, pflicht }        */
  /* ---------------------------------------------------------------- */
  const SEAT_KEYS = new Set(['seat', 'owner', 'by', 'winner']);
  /** Übersetzt innere Sitznummern in die am Tisch, auch in Texten mit {s0}. */
  const outward = (x, sits) => {
    if (typeof x === 'string') return x.replace(/\{s([0-3])\}/g, (_, n) => `{s${sits[n]}}`);
    if (Array.isArray(x)) return x.map((y) => outward(y, sits));
    if (!x || typeof x !== 'object') return x;
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, SEAT_KEYS.has(k) && typeof v === 'number' ? sits[v] : outward(v, sits)]));
  };
  const spread = (list, state, idle) => [0, 1, 2, 3, 4].map((s) => (s === state.out ? idle : list[state.sits.indexOf(s)]));
  const inside = (state, seat) => (seat === state.out ? -1 : state.sits.indexOf(seat));
  const wrap = (ctx, sits) => ({ ...ctx, emit: (e) => ctx.emit(outward(e, sits)) });
  const five = {
    setup(ctx) {
      const sits = [1, 2, 3, 4].map((n) => (ctx.dealer + n) % 5);
      const carry = ctx.carry || {};
      const done = carry.pflicht || [false, false, false, false, false];
      const inner = table.setup({ ...wrap(ctx, sits), dealer: 3, players: 4, around: 5, beside: done[ctx.dealer] ? 0 : 1, carry: { ...carry, pflicht: sits.map((s) => done[s]) } });
      return { sits, out: ctx.dealer, done: inner.pflicht ? done : null, inner };
    },
    turn(state) { const t = table.turn(state.inner); return t === null ? null : state.sits[t]; },
    auto: (state) => table.auto(state.inner),
    legal: (state, seat) => (seat === state.out ? [] : outward(table.legal(state.inner, inside(state, seat)), state.sits)),
    apply(state, seat, actionId, ctx) { table.apply(state.inner, seat === null ? null : inside(state, seat), actionId, wrap(ctx, state.sits)); },
    foul(state, seat) { if (seat !== state.out) table.foul(state.inner, inside(state, seat)); },
    explain: (state, seat, actionId) => outward(explain(state.inner, inside(state, seat), actionId), state.sits),
    result(state) {
      const r = table.result(state.inner);
      if (!r) return null;
      const out = outward(r, state.sits);
      out.points = spread(r.points, state, 0);
      out.winners = r.winners.map((s) => state.sits[s]);
      out.aside = [state.out];
      if (state.done) {
        const done = spread(r.carry.pflicht, state, state.done[state.out]);
        out.carry = { ...r.carry, pflicht: done };
        let next = 'nextDealer' in r ? state.out : (state.out + 1) % 5;
        // Fehlt in der letzten Runde nur noch ein Pflichtsolo, darf dieser Spieler nicht aussetzen.
        if (state.inner.pflicht.left <= 2 && done.filter((d) => !d).length === 1 && !done[next]) next = (next + 1) % 5;
        out.nextDealer = next;
      }
      return out;
    },
    view(state, seat) {
      const idle = seat === state.out;
      const v = outward(table.view(state.inner, idle ? -1 : inside(state, seat)), state.sits);
      v.seats = spread(v.seats, state, { cards: 0, tricks: 0, points: 0, badges: [{ text: { de: 'setzt aus', en: 'sits out' }, tone: 'muted' }] });
      if (state.done && !state.done[state.out]) {   // Auch der Aussetzende schuldet noch ein Pflichtsolo
        const due = v.facts.find((f) => f.label.de === 'Pflichtsolo offen');
        if (due) due.value += `, {s${state.out}}`; else v.facts.push({ label: { de: 'Pflichtsolo offen', en: 'Solo still due' }, value: `{s${state.out}}` });
      }
      if (idle && v.phase === 'vorbehalt') v.prompt = { de: `Du setzt aus. ${v.prompt.de}`, en: `You sit out. ${v.prompt.en}` };
      v.idle = idle;
      // Nach einem freiwilligen Pflichtsolo gibt derselbe noch einmal, deshalb dann kein Versprechen für die nächste Runde
      if (idle) v.tip = state.done ? { de: 'Zu fünft setzt immer der Geber aus.', en: 'With five at the table the dealer sits out.' } : { de: 'Zu fünft setzt immer der Geber aus. In der nächsten Runde spielst du wieder mit.', en: 'With five at the table the dealer sits out. You play again in the next round.' };
      return v;
    },
    determinize(state, seat, rng) { return { ...state, sits: state.sits.slice(), done: state.done && state.done.slice(), inner: table.determinize(state.inner, inside(state, seat), rng) }; },
  };

  const pickTable = (state) => (state.sits ? five : table);
  return {
    settle,
    /** Für die KI: bis zu wie vielen Handkarten diese Ansage noch geht. */
    deadline,
    setup: (ctx) => (ctx.players === 5 ? five : table).setup(ctx),
    ...Object.fromEntries(['turn', 'auto', 'legal', 'apply', 'foul', 'explain', 'result', 'view', 'determinize'].map((fn) => [fn, (state, ...rest) => pickTable(state)[fn](state, ...rest)])),
  };
};
