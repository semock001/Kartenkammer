/*
 * Doppelkopf nach den Turnierspielregeln des Deutschen Doppelkopf-Verbands (DDV),
 * dazu einige verbreitete Hausregeln als Optionen.
 *
 * Ablauf: Vorbehaltsrunde → zwölf Stiche → Abrechnung.
 * Wer zu Re gehört, steht nirgends im Zustand. Es wird immer aus den Kreuz-Damen
 * (Hand und gespielte Karten) abgeleitet, damit nichts auseinanderlaufen kann.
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
    N: { de: 'Fleischlos', en: 'No trumps' },
  };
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

  /* ---------------------------------------------------------------- */
  /* Karten: Trumpf, Stärke, Bedienen                                  */
  /* ---------------------------------------------------------------- */
  /** Trumpfart: 'D' im Normalspiel, sonst die des Solos ('Q','J','C','S','H','D','N'). */
  const mode = (state) => (state.game && state.game.type === 'solo' ? state.game.solo : 'D');

  /** Trumpfstärke, -1 = kein Trumpf. pigs: Karo-Asse sind Schweinchen. */
  function trumpPower(card, m, opt, pigs) {
    const s = card[0];
    const r = card[1];
    if (m === 'N') return -1;
    if (m === 'Q' || m === 'J') return r === m ? 80 + SUIT_POWER[s] : -1;
    if (s === 'H' && r === 'T' && opt.dullen) return 100;
    if (pigs && m === 'D' && s === 'D' && r === 'A') return 110;
    if (r === 'Q') return 90 + SUIT_POWER[s];
    if (r === 'J') return 80 + SUIT_POWER[s];
    return s === m ? 70 + FEHL_POWER[r] : -1;
  }
  const isTrump = (card, state) => trumpPower(card, mode(state), state.opt, false) >= 0;
  /** Farbgruppe zum Bedienen: 'T' oder die Fehlfarbe. */
  const group = (card, state) => (isTrump(card, state) ? 'T' : suit(card));

  function trickWinner(state, trick) {
    const m = mode(state);
    const pigs = state.pigs !== null;
    const strength = (card, lead) => {
      const t = trumpPower(card, m, state.opt, pigs);
      if (t >= 0) return t;
      return !isTrump(lead, state) && suit(card) === suit(lead) ? FEHL_POWER[rank(card)] : -1;
    };
    const later = (card) => state.opt.zweiteDulle && face(card) === 'HT' && trumpPower(card, m, state.opt, pigs) === 100;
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
    const pigs = state.pigs === seat || holdsPiglets(state, seat);
    const trumps = hand.filter((c) => isTrump(c, state)).sort((a, b) => trumpPower(b, m, state.opt, pigs) - trumpPower(a, m, state.opt, pigs) || (a < b ? -1 : 1));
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
  const played = (state, seat, test) => { let n = 0; for (const x of state.log) if (x.seat === seat && test(x.card)) n++; return n; };
  const heldQueens = (state, seat) => state.hands[seat].filter(isQueen).length + played(state, seat, isQueen);
  /** Beide Karo-Asse auf der Hand, und die Regel gilt in diesem Spiel. */
  const holdsPiglets = (state, seat) => state.opt.schweinchen && mode(state) === 'D' && state.hands[seat].filter(isFox).length === 2;

  /** Wahre Partei eines Sitzes: 're', 'kontra' oder null (Hochzeit noch nicht geklärt). */
  function partyOf(state, seat) {
    const g = state.game;
    if (!g) return heldQueens(state, seat) ? 're' : 'kontra';
    if (g.type === 'solo') return seat === g.seat ? 're' : 'kontra';
    if (g.type === 'hochzeit') {
      if (seat === g.seat || seat === g.partner) return 're';
      return g.clarified ? 'kontra' : null;
    }
    return heldQueens(state, seat) ? 're' : 'kontra';
  }

  /** Sitz, der allein spielt (Solo, stilles Solo, missglückte Hochzeit), sonst null. */
  function soloist(state) {
    const g = state.game;
    if (g.type === 'solo') return g.seat;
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
    const out = state.said.slice();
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
  /** Mindestzahl Handkarten für Re/Kontra (0) und die Absagen (1 bis 4). */
  function deadline(state, level) {
    const g = state.game;
    const shift = g.type === 'hochzeit' && g.clarified ? g.clarified - 1 : 0;
    return state.size - 1 - shift - level;
  }

  /** Nächste erlaubte Ansage eines Sitzes: 0 = Re/Kontra, 1 bis 4 = Absage, null = keine. */
  function nextCall(state, seat) {
    if (state.phase !== 'play' || state.trick.length === 4) return null;
    if (state.game.type === 'hochzeit' && !state.game.clarified) return null;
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
    if (mine.late || mine.level === 4) return null;
    return n >= deadline(state, mine.level + 1) ? mine.level + 1 : null;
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
   * r: { eyes, tricks, calls, bonus: [{ type, party }], solo: Sitz|null, bock }
   * Ergebnis: winner ('re'|'kontra'|null), items (Rechenweg), value aus Sicht der
   * Siegerpartei (ohne Sieger: aus Sicht von Re).
   */
  function settle(r) {
    const re = reached(r, 're');
    const winner = re ? 're' : reached(r, 'kontra') ? 'kontra' : null;
    const items = [];
    const add = (party, value, de, en) => items.push({ party, value, label: { de, en } });

    if (winner) add(winner, 1, 'Gewonnen', 'Game won');
    if (winner === 'kontra' && r.solo === null) add('kontra', 1, 'Gegen die Alten', 'Against the old ladies');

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
        add(winner, 2, `${who.de} angesagt`, `${who.en} announced`);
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
    if (r.solo === null) {
      const text = {
        fuchs: { de: 'Fuchs gefangen', en: 'Fox caught' },
        doppelkopf: { de: 'Doppelkopf', en: 'Doppelkopf' },
        karlchen: { de: 'Karlchen macht den letzten Stich', en: 'Charlie wins the last trick' },
      };
      for (const b of r.bonus) add(b.party, 1, `${text[b.type].de} (${PARTY[b.party].de})`, `${text[b.type].en} (${PARTY[b.party].en})`);
    }
    const side = winner || 're';
    return { winner, items, side, value: sum(items, (i) => (i.party === side ? i.value : -i.value)) };
  }

  /** Zahlen für settle() aus einem Zustand. */
  function summary(state) {
    const re = SEATS.map((s) => partyOf(state, s) === 're');
    const by = (list) => ({ re: sum(SEATS, (s) => (re[s] ? list[s] : 0)), kontra: sum(SEATS, (s) => (re[s] ? 0 : list[s])) });
    const bonus = [];
    for (const b of state.bonus) {
      const party = re[b.seat] ? 're' : 'kontra';
      if (b.type === 'fuchs' && re[b.from] === re[b.seat]) continue; // beim Partner gelandet
      bonus.push({ type: b.type, party });
    }
    return { eyes: by(state.eyes), tricks: by(state.tricks), calls: state.calls, bonus, solo: soloist(state), bock: state.bock > 0 };
  }

  /** Meldet Sonderpunkte, sobald der Tisch weiß, dass sie zählen. */
  function announceBonus(state, ctx) {
    if (state.game.type === 'solo') return;
    const known = publicParties(state);
    if (publicSoloist(state) !== null) return;
    for (const b of state.bonus) {
      if (b.shown) continue;
      if (b.type === 'fuchs') {
        if (!known[b.seat] || !known[b.from]) continue;
        b.shown = true;
        if (known[b.seat] !== known[b.from]) ctx.emit({ type: 'bonus', seat: b.seat, text: { de: 'Fuchs gefangen!', en: 'Fox caught!' }, value: 1 });
      } else {
        b.shown = true;
        ctx.emit({ type: 'bonus', seat: b.seat, text: b.type === 'doppelkopf' ? { de: 'Doppelkopf!', en: 'Doppelkopf!' } : { de: 'Karlchen!', en: 'Charlie!' }, value: 1 });
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /* Vorbehalte                                                        */
  /* ---------------------------------------------------------------- */
  /** Alle vier haben sich gemeldet: Solo vor Hochzeit, bei zwei Soli das weiter vorn sitzende. */
  function resolveBids(state, ctx) {
    const order = SEATS.map((i) => (state.first + i) % 4);
    let seat = order.find((s) => state.bids[s].startsWith('solo:'));
    if (seat !== undefined) {
      const solo = state.bids[seat].slice(5);
      state.game = { type: 'solo', solo, seat };
      ctx.emit({ type: 'say', sound: 'announce', seat, text: SOLO_NAME[solo] });
    } else {
      seat = order.find((s) => state.bids[s] === 'hochzeit');
      if (seat !== undefined) {
        state.game = { type: 'hochzeit', seat, partner: null, clarified: 0 };
        ctx.emit({ type: 'say', sound: 'pair', seat, text: { de: 'Hochzeit!', en: 'Marriage!' } });
      } else state.game = { type: 'normal' };
    }
    // Übergangene Vorbehalte bleiben geheim: Der Inhalt wird vergessen.
    state.bids = state.bids.map((b, s) => (b === 'gesund' || s === seat ? b : 'vorbehalt'));
    state.phase = 'play';
    state.turn = state.first;
  }

  /** Unabhängige Kopie. Schneller als clone(); die Einträge im Verlauf ändern sich nie. */
  const copy = (state) => ({
    ...state, opt: { ...state.opt }, hands: state.hands.map((h) => h.slice()), bids: state.bids.slice(), game: state.game && { ...state.game },
    trick: state.trick.slice(), log: state.log.slice(), winners: state.winners.slice(), eyes: state.eyes.slice(), tricks: state.tricks.slice(),
    calls: { re: state.calls.re && { ...state.calls.re }, kontra: state.calls.kontra && { ...state.calls.kontra } },
    said: state.said.slice(), saidAt: state.saidAt.slice(), last: state.last.slice(), bonus: state.bonus.map((b) => ({ ...b })),
  });

  /** Namen einer Partei; die Oberfläche ersetzt {s0} bis {s3}. */
  const pair = (state, party) => SEATS.filter((s) => partyOf(state, s) === party).map((s) => `{s${s}}`).join(', ');

  /** Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt. */
  function tip(state, seat) {
    const { phase, game, trick } = state;
    if (phase === 'vorbehalt') {
      if (state.choosing) return { de: 'Ein Solo zählt dreifach und lohnt sich nur mit einem sehr starken Blatt.', en: 'A solo counts triple and is only worth it with a very strong hand.' };
      return { de: 'Die zwei Spieler mit einer Kreuz-Dame bilden die Partei Re, die anderen beiden Kontra.', en: 'The two players holding a queen of clubs are the Re side, the other two are Kontra.' };
    }
    if (phase !== 'play') return null;
    const m = mode(state);
    if (!trick.length) {
      if (game.type === 'solo') return seat === game.seat ? { de: 'Spiel deine höchsten Karten zuerst, solange sie sicher stechen.', en: 'Lead your highest cards first while they are safe.' } : { de: 'Ihr seid zu dritt gegen einen. Gebt euren Partnern Augen.', en: 'You are three against one. Give your partners card points.' };
      return state.winners.length < 3 ? { de: 'Asse in Kreuz, Pik und Herz früh spielen. Später sticht sie jemand mit Trumpf.', en: 'Play aces of clubs, spades and hearts early. Later someone will trump them.' } : { de: 'Achte darauf, wer wem Augen gibt. So erkennst du deinen Partner.', en: 'Watch who gives points to whom. That reveals your partner.' };
    }
    const g = group(trick[0].card, state);
    const must = state.hands[seat].some((c) => group(c, state) === g);
    if (g === 'T' && m === 'D') return { de: state.opt.dullen ? 'Trumpf von oben: Herz-10, Damen, Buben, dann Karo. Bei gleichen Karten gewinnt die erste.' : 'Trumpf von oben: Damen, Buben, dann Karo. Bei gleichen Karten gewinnt die erste.', en: state.opt.dullen ? 'Trumps from the top: ten of hearts, queens, jacks, then diamonds. Of equal cards the first wins.' : 'Trumps from the top: queens, jacks, then diamonds. Of equal cards the first wins.' };
    if (!must) return { de: 'Mit Trumpf gewinnst du den Stich, wenn niemand höher trumpft.', en: 'A trump wins the trick unless someone trumps higher.' };
    return { de: 'Bedienen heißt: dieselbe Farbe legen. Damen, Buben und Herz-10 zählen als Trumpf.', en: 'You must follow suit. Queens, jacks and the ten of hearts count as trumps.' };
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, card] = actionId.split(/:(.*)/);
    if (verb === 'gesund') return { de: 'ein normales Spiel ist hier das Beste', en: 'a normal game is best here' };
    if (verb === 'hochzeit') return { de: 'so findest du einen Partner', en: 'this finds you a partner' };
    if (verb === 'solo') return { de: 'dein Blatt ist stark genug', en: 'your hand is strong enough' };
    if (verb === 'sagen') return { de: 'du stehst gut, das bringt Extrapunkte', en: 'you are doing well, this earns extra points' };
    if (verb !== 'karte') return null;
    const { trick } = state;
    if (!trick.length) {
      if (!isTrump(card, state) && rank(card) === 'A') return { de: 'das Ass bringt früh sichere Augen', en: 'the ace brings safe points early' };
      return isTrump(card, state) ? { de: 'so ziehst du Trumpf', en: 'this draws trumps' } : { de: 'damit gibst du wenig preis', en: 'this gives little away' };
    }
    const all = trick.concat({ seat, card });
    const w = trickWinner(state, all);
    const pts = sum(all, (x) => eyes(x.card));
    if (w === seat) return trick.length === 3 ? { de: `damit holst du ${pts} Augen`, en: `this wins ${pts} card points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
    const known = publicParties(state);
    if (known[w] && known[w] === partyOf(state, seat) && eyes(card) >= 3) return { de: 'dein Partner liegt vorn, gib ihm Augen', en: 'your partner is winning, add card points' };
    return eyes(card) >= 10 ? { de: 'das könnte dein Partner sein', en: 'this could be your partner' } : { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
  }

  const gameName = (g) => (g.type === 'solo' ? SOLO_NAME[g.solo] : g.type === 'hochzeit' ? { de: 'Hochzeit', en: 'Marriage' } : { de: 'Normalspiel', en: 'Normal game' });

  return {
    explain,

    /** Für Tests und Werkzeuge: Abrechnung ohne Spielzustand. */
    settle,

    setup(ctx) {
      const o = ctx.options;
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck).filter((c) => o.neunen !== false || rank(c) !== '9'), ctx.rng);
      const size = cards.length / 4;
      const first = (ctx.dealer + 1) % 4;
      ctx.emit({ type: 'deal' });
      return {
        phase: 'vorbehalt', dealer: ctx.dealer, first, size,
        opt: { dullen: o.dullen !== false, zweiteDulle: !!o.zweiteDulle, schweinchen: !!o.schweinchen, karlchen: o.karlchen !== false, bock: !!o.bock },
        hands: SEATS.map((s) => cards.slice(s * size, (s + 1) * size)),
        turn: first, bids: [null, null, null, null], choosing: false, game: null,
        trick: [], log: [], winners: [], eyes: [0, 0, 0, 0], tricks: [0, 0, 0, 0],
        calls: { re: null, kontra: null }, said: [null, null, null, null], saidAt: [null, null, null, null], last: [null, null, null, null],
        pigs: null, bonus: [], hearts: false,
        bock: o.bock && ctx.carry && ctx.carry.bock ? ctx.carry.bock : 0,
      };
    },

    turn: (state) => (state.phase === 'end' || state.trick.length === 4 ? null : state.turn),

    auto: (state) => (state.trick.length === 4 ? { id: 'einsammeln', delay: 1300 } : null),

    legal(state, seat) {
      if (state.phase === 'vorbehalt') {
        if (seat !== state.turn) return [];
        if (state.choosing) {
          const g = { de: 'Welches Solo?', en: 'Which solo?' };
          const icon = { Q: undefined, J: undefined, N: 'N' };
          return SOLOS.map((s) => ({ id: `solo:${s}`, label: SOLO_NAME[s], icon: s in icon ? icon[s] : s, group: g }))
            .concat([{ id: 'zurueck', label: { de: 'Zurück', en: 'Back' }, tone: 'muted' }]);
        }
        const both = heldQueens(state, seat) === 2;
        const out = [{ id: 'gesund', label: both ? { de: 'Gesund (heimlich allein)', en: 'Healthy (secretly alone)' } : { de: 'Gesund', en: 'Healthy' }, tone: both ? 'blue' : 'gold' }];
        if (both) out.unshift({ id: 'hochzeit', label: { de: 'Vorbehalt: Hochzeit', en: 'Reservation: marriage' }, tone: 'gold' });
        out.push({ id: 'solo', label: { de: 'Vorbehalt: Solo …', en: 'Reservation: solo …' }, tone: 'muted' });
        return out;
      }
      if (state.phase !== 'play' || state.trick.length === 4) return [];
      const cards = seat === state.turn ? playable(state, seat).map((card) => ({ id: `karte:${card}`, card })) : [];
      return cards.concat(callAction(state, seat));
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');

      if (state.phase === 'vorbehalt') {
        if (actionId === 'solo') { state.choosing = true; return; }
        if (actionId === 'zurueck') { state.choosing = false; return; }
        state.choosing = false;
        state.bids[seat] = actionId;
        ctx.emit({ type: 'say', sound: actionId === 'gesund' ? 'pass' : 'announce', seat, text: actionId === 'gesund' ? { de: 'Gesund', en: 'Healthy' } : { de: 'Vorbehalt', en: 'Reservation' } });
        state.turn = (seat + 1) % 4;
        if (state.turn === state.first) resolveBids(state, ctx);
        return;
      }

      if (verb === 'sagen') {
        const party = partyOf(state, seat);
        if (arg === 're' || arg === 'kontra') {
          state.calls[party] = { level: 0, late: state.hands[seat].length < deadline(state, 0) };
          state.last[seat] = 0;
          ctx.emit({ type: 'say', sound: party === 're' ? 'redouble' : 'double', seat, text: { de: `${PARTY[party].de}!`, en: `${PARTY[party].en}!` } });
        } else {
          const level = LEVELS.findIndex((l) => l && l.id === arg);
          state.calls[party].level = level;
          state.last[seat] = level;
          ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: `${cap(LEVELS[level].name.de)}!`, en: `${cap(LEVELS[level].name.en)}!` } });
        }
        if (!state.said[seat]) { state.said[seat] = party; state.saidAt[seat] = state.log.length; }
        announceBonus(state, ctx);
        return;
      }

      if (verb === 'karte') {
        if (isFox(arg) && state.pigs === null && holdsPiglets(state, seat)) {
          state.pigs = seat;
          ctx.emit({ type: 'say', sound: 'fire', seat, text: { de: 'Schweinchen!', en: 'Piglets!' } });
        }
        state.hands[seat] = state.hands[seat].filter((c) => c !== arg);
        state.trick.push({ seat, card: arg });
        state.log.push({ seat, card: arg });
        state.turn = (seat + 1) % 4;
        return;
      }

      if (verb === 'einsammeln') {
        const { trick, game } = state;
        const winner = trickWinner(state, trick);
        const gain = sum(trick, (x) => eyes(x.card));
        state.eyes[winner] += gain;
        state.tricks[winner] += 1;
        state.winners.push(winner);
        const nr = state.winners.length;
        const done = nr === state.size;

        // Sonderpunkte werden notiert. Ob sie zählen, entscheidet die Abrechnung.
        if (gain >= 40) state.bonus.push({ type: 'doppelkopf', seat: winner, shown: false });
        if (mode(state) === 'D') {
          for (const x of trick) if (isFox(x.card) && x.seat !== winner) state.bonus.push({ type: 'fuchs', seat: winner, from: x.seat, shown: false });
        }
        if (done && state.opt.karlchen && face(trick.find((x) => x.seat === winner).card) === 'CJ') state.bonus.push({ type: 'karlchen', seat: winner, shown: false });
        if (trick.every((x) => suit(x.card) === 'H' && !isTrump(x.card, state))) state.hearts = true;

        state.trick = [];
        state.turn = winner;
        ctx.emit({ type: 'trick', seat: winner, value: gain });

        if (game.type === 'hochzeit' && !game.clarified) {
          if (winner !== game.seat) {
            game.partner = winner;
            game.clarified = nr;
            ctx.emit({ type: 'say', sound: 'pair', seat: winner, text: { de: 'Wir spielen zusammen!', en: 'We are partners!' } });
          } else if (nr === 3) {
            game.clarified = 3;
            ctx.emit({ type: 'say', seat: winner, text: { de: 'Dann spiele ich allein!', en: 'Then I play alone!' } });
          }
        }
        if (done) state.phase = 'end';
        if (game.type !== 'hochzeit' || game.clarified) announceBonus(state, ctx);
      }
    },

    result(state) {
      if (state.phase !== 'end') return null;
      const r = summary(state);
      const { winner, items, side, value } = settle(r);
      const factor = r.bock ? 2 : 1;
      const points = SEATS.map((s) => {
        const sign = partyOf(state, s) === side ? 1 : -1;
        return sign * value * factor * (s === r.solo ? 3 : 1) || 0;
      });
      const lines = items.map((i) => ({ label: winner ? i.label : { de: `${PARTY[i.party].de}: ${i.label.de}`, en: `${PARTY[i.party].en}: ${i.label.en}` }, value: i.party === side ? `+${i.value}` : `−${i.value}` }));
      if (!items.length) lines.push({ label: { de: 'Keine Punkte', en: 'No points' }, value: '0' });
      if (r.solo !== null) lines.push({ label: { de: 'Der Alleinspieler zählt dreifach', en: 'The soloist counts triple' }, value: '× 3' });
      if (r.bock) lines.push({ label: { de: 'Bockrunde', en: 'Bock round' }, value: '× 2' });

      const g = state.game;
      const notes = [];
      let title;
      if (!winner) {
        title = { de: `Beide Absagen verfehlt, ${r.eyes.re} zu ${r.eyes.kontra}`, en: `Both announcements failed, ${r.eyes.re} to ${r.eyes.kontra}` };
      } else if (r.solo !== null) {
        const name = g.type === 'solo' ? SOLO_NAME[g.solo] : g.type === 'normal' ? { de: 'Stilles Solo', en: 'Silent solo' } : { de: 'Hochzeit ohne Partner', en: 'Marriage without a partner' };
        const won = winner === 're';
        title = { de: `${name.de} ${won ? 'gewonnen' : 'verloren'} mit ${r.eyes.re} zu ${r.eyes.kontra}`, en: `${name.en} ${won ? 'won' : 'lost'}, ${r.eyes.re} to ${r.eyes.kontra}` };
      } else {
        notes.push({ de: `Re: ${pair(state, 're')}. Kontra: ${pair(state, 'kontra')}.`, en: `Re: ${pair(state, 're')}. Kontra: ${pair(state, 'kontra')}.` });
        title = { de: `${PARTY[winner].de} gewinnt mit ${r.eyes[winner]} zu ${r.eyes[other(winner)]}`, en: `${PARTY[winner].en} wins, ${r.eyes[winner]} to ${r.eyes[other(winner)]}` };
      }
      const out = {
        points,
        winners: winner ? SEATS.filter((s) => partyOf(state, s) === winner) : [],
        title, lines, notes,
        total: String(value * factor * (r.solo !== null ? 3 : 1)).replace('-', '−'),
      };
      if (state.opt.bock) {
        const trigger = r.solo === null && (state.hearts || value === 0);
        const left = Math.max(0, state.bock - 1) + (trigger ? 4 : 0);
        if (trigger) lines.push({ label: { de: 'Die nächsten Spiele zählen doppelt', en: 'The next deals count double' }, value: `${left}` });
        out.carry = left ? { bock: left } : null;
      }
      return out;
    },

    view(state, seat) {
      const { phase, game, trick, calls } = state;
      const active = this.turn(state);
      const me = seat >= 0 && seat === active;
      const known = publicParties(state);
      const all = known.every(Boolean);
      const alone = game ? publicSoloist(state) : null;
      const own = seat >= 0 ? partyOf(state, seat) : null;
      const both = seat >= 0 && heldQueens(state, seat) === 2;
      const secret = both && game && game.type === 'normal';

      const zones = SEATS.map((s) => ({
        id: `hand${s}`, kind: 'hand', owner: s,
        cards: s === seat ? sortHand(state, s).map((c) => show(c)) : kit.hide(state.hands[s].length, `h${s}-`),
      }));
      zones.push({ id: 'stich', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });

      /* Hinweiszeile */
      let prompt;
      if (phase === 'vorbehalt') {
        if (!me) prompt = { de: `{s${active}} prüft das Blatt`, en: `{s${active}} checks their hand` };
        else if (state.choosing) prompt = { de: 'Im Solo spielst du allein gegen drei. Was soll Trumpf sein?', en: 'In a solo you play alone against three. What should be trumps?' };
        else if (both) prompt = { de: 'Beide Kreuz-Damen! Sag Hochzeit an und finde einen Partner', en: 'Both queens of clubs! Announce a marriage and find a partner' };
        else if (own === 're') prompt = { de: 'Du hast eine Kreuz-Dame und bist Re. Ohne Solo sagst du „Gesund“', en: 'You hold a queen of clubs, so you are Re. Without a solo, say “healthy”' };
        else prompt = { de: 'Du hast keine Kreuz-Dame und bist Kontra. Ohne Solo sagst du „Gesund“', en: 'You hold no queen of clubs, so you are Kontra. Without a solo, say “healthy”' };
      } else if (phase === 'end') prompt = { de: 'Spiel beendet', en: 'Deal over' };
      else if (trick.length === 4) {
        const w = trickWinner(state, trick);
        const gain = sum(trick, (x) => eyes(x.card));
        prompt = w === seat ? { de: `Dein Stich mit ${gain} Augen`, en: `Your trick, ${gain} points` } : { de: `Stich für {s${w}}: ${gain} Augen`, en: `{s${w}} takes the trick, ${gain} points` };
      } else if (me && trick.length) {
        const g = group(trick[0].card, state);
        const must = state.hands[seat].some((c) => group(c, state) === g);
        const what = g === 'T' ? { de: 'Trumpf', en: 'trumps' } : { de: SUIT_NAMES[g].de, en: SUIT_NAMES[g].en.toLowerCase() };
        const canRuff = g !== 'T' && state.hands[seat].some((c) => isTrump(c, state));
        if (must) prompt = { de: `Du bist dran: ${what.de} bedienen`, en: `Your turn: follow ${what.en}` };
        else if (canRuff) prompt = { de: `Kein ${what.de}: Stich mit Trumpf oder wirf ab`, en: `No ${what.en}: take it with a trump or discard` };
        else prompt = { de: `Kein ${what.de}: Du darfst jede Karte spielen`, en: `No ${what.en}: play any card` };
      } else if (me) {
        const ace = state.winners.length < 3 && mode(state) === 'D' && state.hands[seat].some((c) => rank(c) === 'A' && !isTrump(c, state));
        prompt = ace ? { de: 'Du spielst aus. Ein Ass in Kreuz, Pik oder Herz ist oft ein guter Anfang', en: 'You lead. An ace of clubs, spades or hearts is often a good start' } : { de: 'Du spielst aus', en: 'You lead' };
      } else if (seat >= 0 && nextCall(state, seat) !== null) prompt = { de: `{s${active}} ist dran. Ansagen darfst du trotzdem`, en: `{s${active}} to play. You may still announce` };
      else prompt = { de: `{s${active}} ist dran`, en: `{s${active}} to play` };
      if (phase === 'play' && game.type === 'hochzeit' && !game.clarified && me && !trick.length) {
        prompt = seat === game.seat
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
          if (game.type === 'normal' && s === alone) badges.push({ text: { de: 'Stilles Solo', en: 'Silent solo' }, tone: 'gold' });
          if (known[s]) badges.push({ text: PARTY[known[s]], tone: known[s] === 're' ? 'gold' : 'blue' });
          else if (s === seat && own) badges.push({ text: { de: `Du bist ${PARTY[own].de}`, en: `You are ${PARTY[own].en}` }, tone: own === 're' ? 'gold' : 'blue' });
          if (state.last[s] !== null) {
            const l = state.last[s];
            badges.push({ text: l === 0 ? { de: `Sagt ${PARTY[state.said[s]].de}`, en: `Says ${PARTY[state.said[s]].en}` } : { de: `Sagt ${LEVELS[l].name.de}`, en: `Says ${LEVELS[l].name.en}` }, tone: 'red' });
          }
          if (state.pigs === s) badges.push({ text: { de: 'Schweinchen', en: 'Piglets' }, tone: 'green' });
        }
        return { cards: state.hands[s].length, tricks: state.tricks[s], points: state.eyes[s], badges };
      });

      /* Eckdaten */
      const facts = [];
      if (game) {
        facts.push({ label: { de: 'Spiel', en: 'Game' }, value: gameName(game) });
        const m = mode(state);
        const trumps = m === 'N' ? { de: 'keiner', en: 'none' } : m === 'Q' ? { de: 'nur Damen', en: 'queens only' } : m === 'J' ? { de: 'nur Buben', en: 'jacks only' } : SUIT_NAMES[m];
        facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, value: trumps, ...(m === 'Q' || m === 'J' ? {} : { icon: m }) });
      }
      if (seat >= 0) {
        const team = own === null ? { de: 'noch offen', en: 'still open' }
          : secret ? { de: 'Re, allein', en: 'Re, alone' }
            : own === 're' && !(game && game.type === 'solo') ? { de: 'Re (Kreuz-Dame)', en: 'Re (queen of clubs)' } : PARTY[own];
        facts.push({ label: { de: 'Deine Partei', en: 'Your side' }, value: game && game.type === 'hochzeit' && own ? PARTY[own] : team });
      }
      if (game && game.type === 'hochzeit' && !game.clarified) facts.push({ label: { de: 'Partner', en: 'Partner' }, value: { de: 'wird in Stich 1 bis 3 gefunden', en: 'found in tricks 1 to 3' } });
      for (const party of ['re', 'kontra']) {
        const c = calls[party];
        if (c) facts.push({ label: { de: `${PARTY[party].de} sagt`, en: `${PARTY[party].en} says` }, value: c.level ? { de: `${PARTY[party].de}, ${LEVELS[c.level].name.de}`, en: `${PARTY[party].en}, ${LEVELS[c.level].name.en}` } : PARTY[party] });
      }
      if (seat >= 0 && state.pigs === null && holdsPiglets(state, seat)) facts.push({ label: { de: 'Schweinchen', en: 'Piglets' }, value: { de: 'Deine Karo-Asse sind die höchsten Trümpfe', en: 'Your aces of diamonds are the highest trumps' } });
      if (state.bock) facts.push({ label: { de: 'Bockrunde', en: 'Bock round' }, value: { de: `noch ${state.bock}`, en: `${state.bock} left` } });

      /* Was das Spiel nach heutigem Stand mindestens wert ist */
      let score = null;
      if (game) {
        const left = 1 + sum(['re', 'kontra'], (p) => (calls[p] ? 2 + calls[p].level : 0));
        const triple = alone !== null || secret;
        const right = (triple ? 3 : 1) * (state.bock ? 2 : 1);
        score = {
          left, right, op: '×', total: left * right,
          leftLabel: { de: 'Spielpunkte', en: 'Game points' },
          rightLabel: triple ? (state.bock ? { de: 'Solo und Bock', en: 'Solo and Bock' } : { de: 'Solo', en: 'Solo' }) : state.bock ? { de: 'Bock', en: 'Bock' } : { de: 'Faktor', en: 'Factor' },
        };
      }

      /* Augen der Parteien erst, wenn alle Parteien offen liegen */
      const meters = !game || !all ? [] : ['re', 'kontra'].map((p) => ({
        label: { de: `Augen ${PARTY[p].de}`, en: `${PARTY[p].en} points` },
        value: sum(SEATS, (s) => (known[s] === p ? state.eyes[s] : 0)), max: 240, goal: goal(calls, p),
      }));

      const n = state.winners.length;
      return {
        phase, prompt, tip: me ? tip(state, seat) : null, seats, zones, facts, score, meters,
        lastTrick: n ? { winner: state.winners[n - 1], cards: state.log.slice((n - 1) * 4, n * 4).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    /**
     * Verteilt alles, was seat nicht sehen kann, neu. Berücksichtigt nicht bediente
     * Farben, Ansagen, Hochzeit, Schweinchen und die Kreuz-Damen. Ein stilles Solo
     * bleibt möglich, kommt aber nur so selten vor wie am echten Tisch.
     */
    determinize(state, seat, rng) {
      const s = copy(state);
      if (s.phase === 'end') return s;
      const g = s.game;
      const others = SEATS.filter((x) => x !== seat);
      const gone = g ? voids(s) : [{}, {}, {}, {}];
      const known = publicParties(s);
      const pool = [];
      for (const o of others) pool.push(...s.hands[o]);
      if (others.includes(s.turn)) s.choosing = false;

      // Wer darf welche Karte haben?
      const noFox = {};
      if (g && s.opt.schweinchen && mode(s) === 'D' && s.pigs === null) {
        const first = s.log.find((x) => isFox(x.card));
        if (first) noFox[first.seat] = true;
      }
      const noQueen = {};
      if (g && g.type === 'normal') for (const o of others) if (known[o] === 'kontra') noQueen[o] = true;
      const allowed = (card, o) => !(g && gone[o][group(card, s)]) && !(noQueen[o] && isQueen(card)) && !(noFox[o] && isFox(card));

      // Geheime Vorbehalte neu auswürfeln; wer Hochzeit meldet, hat beide Kreuz-Damen.
      const queens = pool.filter(isQueen);
      let bride = null;
      if (!g) {
        for (const o of others) {
          if (!s.bids[o] || s.bids[o] === 'gesund') continue;
          if (queens.length === 2 && bride === null && rng() < 0.8) { bride = o; s.bids[o] = 'hochzeit'; } else s.bids[o] = `solo:${SOLOS[Math.floor(rng() * SOLOS.length)]}`;
        }
      } else if (g.type === 'hochzeit' && g.seat !== seat) bride = g.seat;
      else if (g.type === 'solo') {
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
          if (g && g.type === 'normal') {
            if (known[o] === 're' && total === 0) return;
            if (total === 2) w *= 0.05;
          }
        }
        plans.push({ plan, w });
      };
      const spots = queens.map((q) => others.filter((o) => allowed(q, o)));
      if (queens.length === 0) weigh([]);
      else if (queens.length === 1) for (const a of spots[0]) weigh([a]);
      else for (const a of spots[0]) for (const b of spots[1]) weigh([a, b]);

      const foxes = s.pigs !== null && s.pigs !== seat ? pool.filter(isFox) : [];
      const rest = kit.shuffle(pool.filter((c) => !isQueen(c) && !foxes.includes(c)), rng);
      const options = new Map(rest.map((c) => [c, others.filter((o) => allowed(c, o))]));
      rest.sort((a, b) => options.get(a).length - options.get(b).length);

      while (plans.length) {
        let x = rng() * sum(plans, (p) => p.w);
        let i = 0;
        while (i < plans.length - 1 && (x -= plans[i].w) > 0) i++;
        const { plan } = plans.splice(i, 1)[0];
        const hands = {};
        for (const o of others) hands[o] = [];
        const fixed = new Set();
        queens.forEach((q, k) => { hands[plan[k]].push(q); fixed.add(q); });
        for (const f of foxes) { hands[s.pigs].push(f); fixed.add(f); }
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
          return s;
        }
      }
      // Kommt nicht vor, solange die Annahmen oben zur Wirklichkeit passen (siehe Tests).
      // Wenn doch, dann lieber eine unpassende Verteilung als die echte.
      s.loose = true;
      const mixed = kit.shuffle(pool, rng);
      for (const o of others) s.hands[o] = mixed.splice(0, room[o]);
      return s;
    },
  };
};
