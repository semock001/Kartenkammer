/*
 * Quartett mit den Kammermonstern. Lizenz: AGPL-3.0-only.
 *
 * Zwei Spiele mit demselben Blatt (state.art):
 *   sammeln  fragen, merken, vier Karten einer Gruppe ablegen
 *   trumpf   jeder hat einen Stapel, die obersten Karten werden in einem Wert verglichen
 *
 * Karten: Der Rang 7 bis A ist die Gruppe A bis H, die Farbe C S H D das Mitglied 1 bis 4.
 * „H9“ ist also C3. Bilder und Titel stecken im Kartenset quartett-monster, Werte und Sprüche hier.
 *
 * Ablauf Sammeln (state.phase):
 *   start    → jemand hat schon ein Quartett bekommen und legt es ab (von selbst)
 *   frage    → state.turn sucht Gruppe, Karte und Person aus
 *   gefragt  → die Frage steht im Raum (von selbst weiter)
 *   antwort  → Ja oder Nein ist zu lesen, danach wechselt vielleicht der Zug
 *   zieht    → jemand hat eine Karte vom Nachziehstapel genommen
 *   quartett → vier Karten liegen kurz offen in der Mitte
 *   end
 * Mit Hausregeln kommen dazu:
 *   geben    → „nur eine Karte je Gruppe“: Die gefragte Person sucht sie aus
 *   vergessen→ „Bitte und danke“: Ohne Danke wandert die Karte zurück (von selbst weiter)
 *   ziehen   → „Quartette ziehen“ (regeln.blind): state.turn zieht bei state.opfer eine verdeckte Karte, gefragt wird nie
 * Ablauf Trumpf: wahl → vergleich → wahl … end
 *   Mit drei Karten zur Auswahl liegt dazwischen legen: Der Ansager hat Karte und Wert genannt, die anderen suchen ihre aus.
 * In beiden kann foul dazwischenkommen: Ein falscher Versuch hat den Zug gekostet, das steht kurz da.
 *
 * Was alle wissen, steht im Zustand: state.wer[karte] ist eine Bitmaske der Orte, an denen die Karte nach
 * allen Fragen und Antworten liegen kann (Bit 0 bis 4: Sitz, das nächste Bit: Nachziehstapel).
 * state.wann[karte] ist die Nummer der letzten Frage danach, so kann eine KI auch etwas vergessen.
 * state.min[sitz][gruppe] sagt, wie viele Karten der Gruppe dort mindestens sind: Wer fragt, hat eine.
 * state.wissen[sitz] ist dasselbe wie wer, aber aus Sicht dieses Sitzes und mit allem, was er schon geschlossen hat.
 * Zieht jemand eine Karte, geht so nichts Sicheres verloren.
 * denken() macht daraus zusammen mit dem eigenen Blatt sicheres Wissen, für Merkzettel, Tipps und KI.
 */
export default (kit) => {
  const { rank, suit, show, hide, clone } = kit;
  const RANKS = '789TJQKA'; const SUITS = 'CSHD'; const LETTERS = 'ABCDEFGH';
  const LIMIT = { 2: 60, 3: 60, 4: 75, 5: 90 };   // Notbremse beim Sammeln: Ohne Weiterfragen kann man sich Karten endlos gegenseitig abnehmen
  const BLIND = { 2: 40, 3: 45, 4: 60, 5: 60 };   // so viele Züge beim blinden Ziehen. Bis alle Quartette voll sind, dauert es sonst ewig
  const LONG = 300; const LONG3 = 150;       // Notbremse beim Trumpf-Quartett ohne Obergrenze, mit drei Karten zur Auswahl früher
  const MONSTER = 'H9.0';                    // C3 Leselotte, sonst die schwächste Karte, schlägt mit Hausregel fast alle
  const NEAR = 10;                           // ab so wenigen übrigen Fragen steht es auf dem Tisch

  /* ---------------------------------------------------------------- */
  /* Die Monster                                                        */
  /* ---------------------------------------------------------------- */
  const GROUPS = [['Kellergeister', 'cellar ghosts'], ['Sumpfwesen', 'swamp folk'], ['Bücherwürmer', 'bookworms'], ['Wetterkobolde', 'weather imps'], ['Küchenmonster', 'kitchen monsters'], ['Felsbrummer', 'rock grumblers'], ['Sternenwichte', 'star sprites'], ['Flauschmonster', 'fluffy monsters']];
  /** Größe in cm, Schreck, Tempo in km/h, Alter in Jahren, Mief. Beim Mief ist weniger mehr. */
  const VALUES = [
    { name: { de: 'Größe', en: 'Size' }, unit: { de: ' cm', en: ' cm' } }, { name: { de: 'Schreck', en: 'Fright' } }, { name: { de: 'Tempo', en: 'Speed' }, unit: { de: ' km/h', en: ' km/h' } },
    { name: { de: 'Alter', en: 'Age' }, unit: { de: ' Jahre', en: ' years' }, one: { de: ' Jahr', en: ' year' }, dative: { de: ' Jahren', en: ' years' } }, { name: { de: 'Mief', en: 'Stink' }, low: true },
  ];
  const MONSTERS = [
    ['Mottrich', [168, 65, 18, 410, 60], 'Hat mehr Löcher als Gespenst.', 'More holes than ghost.'],
    ['Gurkuline', [24, 30, 5, 765, 75], 'Spukt sauer, aber knackig.', 'Haunts with a sour crunch.'],
    ['Klimper', [175, 80, 11, 600, 35], 'Hat alle Schlüssel, nur nie den richtigen.', 'Has every key except the right one.'],
    ['Knollbert', [95, 75, 8, 45, 65], 'Fürchtet sich nur vor Kartoffelpuffern.', 'Afraid of nothing but potato pancakes.'],
    ['Modderik', [210, 70, 2, 340, 95], 'Duscht nur bei Regen, und dann im Schlamm.', 'Only showers in the rain, and then in mud.'],
    ['Blubbine', [84, 25, 52, 50, 40], 'Übt seit Jahren die perfekte Blase.', 'Has practised the perfect bubble for years.'],
    ['Quabbo', [66, 85, 41, 19, 85], 'Kann nicht flüstern.', 'Cannot whisper.'],
    ['Lulatsch', [480, 60, 38, 265, 65], 'Merkt erst am Donnerstag, dass am Montag der Schwanz kalt war.', 'Had a cold tail on Monday and noticed on Thursday.'],
    ['Schmökrat', [31, 10, 4, 88, 10], 'Liest Bücher von innen.', 'Reads books from the inside.'],
    ['Tintula', [19, 25, 7, 147, 15], 'Schreibt Drohbriefe in wunderschöner Schrift.', 'Writes threatening letters in lovely handwriting.'],
    ['Leselotte', [45, 5, 1, 120, 5], 'Bitte nicht stören, es wird gerade spannend.', 'Do not disturb, this is the good bit.'],
    ['Foliantus', [58, 20, 3, 790, 25], 'Weiß alles, aber erst nach dem Mittagsschlaf.', 'Knows everything, but only after a nap.'],
    ['Pladder', [95, 35, 46, 63, 10], 'Bringt den Regen selbst mit.', 'Brings the rain along.'],
    ['Blitzine', [72, 85, 122, 9, 30], 'War schon da, bevor du gerufen hast.', 'Was there before you called.'],
    ['Bibberich', [104, 40, 27, 230, 0], 'Friert sogar im Backofen.', 'Shivers even in the oven.'],
    ['Pustolin', [87, 45, 108, 77, 20], 'Pustet Kerzen im Nachbardorf aus.', 'Blows out candles in the next village.'],
    ['Brodulf', [63, 75, 13, 58, 90], 'Was im Topf ist, weiß niemand. Auch Brodulf nicht.', 'Nobody knows what is in the pot. Not even Brodulf.'],
    ['Toastav', [29, 40, 62, 16, 45], 'Ist morgens zuerst wach und erzählt es allen.', 'Up first in the morning, and tells everyone.'],
    ['Zwiebella', [17, 80, 16, 1, 90], 'Bringt alle zum Weinen, sich selbst zuerst.', 'Makes everybody cry, starting with itself.'],
    ['Teekla', [26, 15, 11, 105, 5], 'Pfeift auf alles, meistens um vier.', 'Whistles at everything, mostly at teatime.'],
    ['Gerölf', [420, 90, 6, 810, 55], 'Steht seit 810 Jahren im Weg.', 'Has been in the way for 810 years.'],
    ['Glitzberta', [133, 35, 1, 720, 5], 'Funkelt dich böse an, aber sehr hübsch.', 'Glares at you, very prettily.'],
    ['Lavinia', [390, 95, 9, 830, 95], 'Kocht erst vor Wut und dann das Essen.', 'Boils with rage first and dinner second.'],
    ['Kieselinde', [118, 20, 2, 560, 10], 'Steht nur still, weil sonst alles umfällt.', 'Stands still, or it all falls down.'],
    ['Mondolin', [245, 15, 29, 980, 20], 'Spielt Schlaflieder und schläft zuerst ein.', 'Plays lullabies and falls asleep first.'],
    ['Ringolf', [350, 40, 48, 870, 30], 'Hält den Reifen seit 870 Jahren oben.', 'Has kept that hoop up for 870 years.'],
    ['Kometa', [148, 50, 130, 640, 55], 'Kommt alle 76 Jahre vorbei und bleibt zum Essen.', 'Visits every 76 years and stays for dinner.'],
    ['Antenno', [138, 70, 95, 34, 10], 'Empfängt 900 Sender. Überall läuft Wetter.', 'Picks up 900 channels. All of them show the weather.'],
    ['Zotteline', [190, 45, 20, 39, 50], 'War 39 Jahre nicht beim Friseur.', 'Has not had a haircut in 39 years.'],
    ['Wuschka', [41, 60, 62, 7, 70], 'Zwinkert nie, weil es dann dunkel wird.', 'Never winks, because then it gets dark.'],
    ['Sockrates', [155, 65, 24, 610, 100], 'Weiß, dass eine Socke fehlt. Sie war lecker.', 'Knows that a sock is missing. It was tasty.'],
    ['Knuddolf', [225, 30, 35, 28, 70], 'Umarmt zuerst und fragt später.', 'Hugs first, asks later.'],
  ];
  const groupOf = (card) => RANKS.indexOf(rank(card)); const memberOf = (card) => SUITS.indexOf(suit(card));
  const monster = (card) => MONSTERS[groupOf(card) * 4 + memberOf(card)];
  const code = (card) => `${LETTERS[groupOf(card)]}${memberOf(card) + 1}`;
  const full = (card) => `${code(card)} ${monster(card)[0]}`;
  const value = (card, k) => monster(card)[1][k];
  const joke = (card) => { const [name, , de, en] = monster(card); return { de: `${name}: ${de}`, en: `${name}: ${en}` }; };
  const cardsOf = (g) => [...SUITS].map((x) => `${x}${RANKS[g]}.0`);
  const sorted = (hand) => hand.slice().sort((a, b) => groupOf(a) - groupOf(b) || memberOf(a) - memberOf(b));

  /* ---------------------------------------------------------------- */
  /* Kleine Helfer                                                     */
  /* ---------------------------------------------------------------- */
  const s = (i) => `{s${i}}`;
  const bit = (i) => 1 << i;
  const size = (state) => state.hands.length;
  const nextWith = (state, from) => { const n = size(state); for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (state.hands[i].length) return i; } return null; };
  const count = (hand, g) => hand.filter((c) => groupOf(c) === g).length;
  const complete = (hand) => [...LETTERS].map((_, g) => g).filter((g) => count(hand, g) === 4);
  const missing = (state, seat, g) => cardsOf(g).filter((c) => !state.hands[seat].includes(c));
  const openGroups = (state) => { const gone = state.laid.flat(); return [...LETTERS.slice(0, state.cards.length / 4)].map((_, g) => g).filter((g) => !gone.includes(g)); };
  const cardsText = (n) => ({ de: n === 1 ? '1 Karte' : `${n} Karten`, en: n === 1 ? '1 card' : `${n} cards` });
  /** Hat seat eine von mehreren fehlenden Karten ausgesucht? */
  const narrow = (state, seat) => state.karte !== null && missing(state, seat, state.wahl).length > 1;
  /** Merkt sich die Gruppe. Fehlt darin nur eine Karte, ist sie gleich mitgewählt. Zu zweit fragt schon der Tipp auf die Karte. */
  function choose(state, seat, g) {
    state.wahl = g; state.karte = null; if (g === null || !state.regeln.genau || askable(state, seat).length < 2) return;
    const lack = missing(state, seat, g); if (lack.length === 1) [state.karte] = lack;
  }
  /** Hausregel „Bitte und danke“ */
  const magic = (state) => !!state.regeln.zauber && state.regeln.zauber !== 'aus';
  /** Wen kann seat fragen? Alle, die noch Karten haben. */
  const askable = (state, seat) => state.hands.map((_, i) => i).filter((i) => i !== seat && state.hands[i].length);

  /* ---------------------------------------------------------------- */
  /* Sammeln: was alle wissen                                          */
  /* ---------------------------------------------------------------- */
  const at = (state, card) => state.cards.indexOf(card);
  const STOCK = (state) => bit(size(state));

  /** Alle halten fest, was sie bis hierher schließen können, danach ändert change(maske, karte, wer) die Lage. −1 heißt: was alle wissen. */
  function learn(state, change) {
    const next = [-1, ...state.hands.keys()].map((v) => denken(state, v).map((m, i) => (m ? change(m, state.cards[i], v) : 0))); [state.wer, ...state.wissen] = next;
  }
  /** seat zieht eine Karte. Welche es ist, weiß nur seat. */
  function draw(state, seat) {
    const all = STOCK(state); const last = state.stock.length === 1; const card = state.stock.at(-1);
    learn(state, (m, c, v) => { if (v === seat) return c === card ? bit(seat) : last ? m & ~all : m; return m & all ? (m | bit(seat)) & (last ? ~all : ~0) : m; });
    state.stock.pop(); state.hands[seat].push(card);
  }
  function learnAsk(state) {
    const { by, g, card } = state.frage;
    if (!state.regeln.bluff) learn(state, (m, c) => (c === card ? m & ~bit(by) : m));
    if (!state.regeln.jede) state.min[by][g] = Math.max(1, state.min[by][g]); for (const c of card ? [card] : cardsOf(g)) state.wann[at(state, c)] = state.fragen;
  }
  /** Diese Karten wandern offen zum Fragenden. Was sonst gefragt war, hat die Person nicht. Wird vor dem Umlegen aufgerufen. chosen: Sie hat eine von mehreren ausgesucht, der Rest bleibt dort. */
  function learnAnswer(state, cards, chosen = false) {
    const { by, to, g, card } = state.frage;
    learn(state, (m, c) => (cards.includes(c) ? bit(by) : c === card || (!card && !chosen && groupOf(c) === g) ? m & ~bit(to) : m));
    state.min[by][g] = Math.min(4, state.min[by][g] + cards.length); state.min[to][g] = chosen ? Math.max(1, state.min[to][g] - 1) : card ? Math.max(0, state.min[to][g] - cards.length) : 0;
  }
  /** seat zieht blind eine Karte bei from. Welche, wissen nur die beiden, alle anderen halten jede von dort für möglich. */
  function learnBlind(state, seat, from, card) {
    learn(state, (m, c, v) => { if (v === seat || v === from) return c === card ? bit(seat) : m; return m & bit(from) ? m | bit(seat) : m; });
  }

  /**
   * Alles, was viewer sicher schließen kann: Bitmasken je Karte, so eng wie möglich. −1 weiß nur, was alle wissen.
   * Benutzt das eigene Blatt, die Kartenzahlen und die Mindestzahlen aus den Fragen, sonst nichts.
   */
  function denken(state, viewer) {
    const n = size(state); const places = n + (state.stock.length ? 1 : 0); const sizes = [...state.hands.map((h) => h.length), state.stock.length];
    const base = viewer < 0 ? state.wer : state.wissen[viewer];
    const m = base.map((x, i) => (viewer < 0 || !x ? x : state.hands[viewer].includes(state.cards[i]) ? bit(viewer) : x & ~bit(viewer)));
    const own = fullHands(state);
    let again = true; const set = (i, x) => { if (m[i] !== x) { m[i] = x; again = true; } };
    while (again) {
      again = false;
      for (let p = 0; p < places; p++) {
        const b = bit(p); let sure = 0; let may = 0; for (const x of m) { if (x === b) sure++; if (x & b) may++; }
        if (sure === sizes[p] && may > sure) m.forEach((x, i) => { if (x !== b && x & b) set(i, x & ~b); }); else if (may === sizes[p] && may > sure) m.forEach((x, i) => { if (x & b) set(i, b); });
        if (p === n) continue;
        for (let g = 0; g < 8; g++) {
          const idx = []; let fix = 0; for (let k = 0; k < 4; k++) { const i = state.platz[g * 4 + k]; if (i >= 0 && m[i] & b) { idx.push(i); if (m[i] === b) fix++; } }
          if (idx.length <= state.min[p][g]) for (const i of idx) set(i, b); else if (!own && fix === 3 && idx.length === 4) for (const i of idx) if (m[i] !== b) set(i, m[i] & ~b);
        }
      }
    }
    return m;
  }
  /** Kann gerade jemand ein ganzes Quartett auf der Hand haben? Sonst liegt es längst auf dem Tisch. */
  const fullHands = (state) => state.regeln.ansagen || ['start', 'antwort', 'geben', 'vergessen', 'zieht', 'quartett'].includes(state.phase);
  /** Bei wem steckt die Karte sicher? Sitz, „stapel“ oder null. */
  function holder(state, mask) { const n = size(state); for (let i = 0; i < n; i++) if (mask === bit(i)) return i; return mask === STOCK(state) ? 'stapel' : null; }
  /** Fehlende Karten eigener Gruppen, deren Besitzer sicher ist. */
  function safeAsks(state, seat) {
    const m = denken(state, seat); const out = [];
    for (const g of openGroups(state)) if (state.regeln.jede || count(state.hands[seat], g)) for (const c of missing(state, seat, g)) { const who = holder(state, m[at(state, c)]); if (typeof who === 'number') out.push({ card: c, who }); }
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Sammeln: Ablauf                                                   */
  /* ---------------------------------------------------------------- */
  function setupSammeln(state, cards, ctx) {
    const n = ctx.players; const { blind } = state.regeln; const stapel = state.regeln.stapel && !blind; const small = cards.length === 24;
    const each = stapel ? { 2: small ? 8 : 10, 3: small ? 6 : 7, 4: small ? 4 : 6, 5: small ? 4 : 5 }[n] : Infinity;
    cards.forEach((c, i) => { const seat = (ctx.dealer + 1 + i) % n; if (i < each * n) state.hands[seat].push(c); else state.stock.push(c); });
    const everywhere = (1 << (n + (state.stock.length ? 1 : 0))) - 1;
    Object.assign(state, { platz: [...LETTERS].flatMap((_, g) => cardsOf(g).map((c) => at(state, c))), wer: state.cards.map(() => everywhere), wissen: state.hands.map(() => state.cards.map(() => everywhere)), wann: state.cards.map(() => -99), min: state.hands.map(() => Array(8).fill(0)), laid: state.hands.map(() => []), wahl: null, karte: null, frage: null, treffer: null, fertig: null, fragen: 0, grenze: blind ? BLIND[n] : LIMIT[n], folgt: null, gleiche: null, zieher: null, bitte: false, danke: null, opfer: null });
    if (!state.regeln.ansagen && state.hands.some((h) => complete(h).length)) state.phase = 'start'; else if (blind) { state.phase = 'ziehen'; aim(state); }
  }
  /** Quartette ziehen: Zu zweit und wenn sonst niemand mehr Karten hat, steht fest, bei wem gezogen wird. */
  const aim = (state) => { const people = askable(state, state.turn); state.opfer = people.length === 1 ? people[0] : null; };

  /** seat legt Gruppe g ab: Die vier Karten liegen erst kurz in der Mitte. Danach fragt next. note: Das Ansagen wurde vergessen. */
  function layDown(state, seat, g, next, ctx, note = false) {
    state.hands[seat] = state.hands[seat].filter((c) => groupOf(c) !== g); state.fertig = { seat, g, note }; state.danke = null; state.folgt = next; state.phase = 'quartett'; state.wahl = null; state.karte = null; state.frage = null; state.neu = null;
    for (const c of cardsOf(g)) for (const m of [state.wer, ...state.wissen]) m[at(state, c)] = 0; for (const row of state.min) row[g] = 0;
    ctx.emit({ type: 'say', seat, sound: note ? 'bust' : 'done', text: note ? { de: 'Ach, mein Quartett!', en: 'Oh, my quartet!' } : { de: 'Quartett!', en: 'Quartet!' } }); ctx.emit({ type: 'bonus', seat, sound: 'meld', text: { de: `Quartett ${LETTERS[g]}`, en: `Quartet ${LETTERS[g]}` } });
  }

  /** Zu viele Fragen: Was noch offen ist, bekommt, wer die meisten Karten davon hat. Bei Gleichstand niemand. */
  function share(state) {
    for (const g of openGroups(state)) { const n = state.hands.map((h) => count(h, g)); const best = Math.max(...n); if (n.filter((x) => x === best).length !== 1) continue; state.laid[n.indexOf(best)].push(g); state.hands = state.hands.map((h) => h.filter((c) => groupOf(c) !== g)); }
  }

  /** seat zieht vom Stapel. Das steht einen Moment lang da, danach fragt next weiter, vielleicht in Gruppe g. */
  function take(state, seat, next, g, ctx) {
    draw(state, seat); state.phase = 'zieht'; state.zieher = seat; state.folgt = next; state.gleiche = g; state.wahl = null; state.karte = null; state.neu = { seat, cards: [state.hands[seat].at(-1)], von: 'stapel' }; state.glueck = false;
    ctx.emit({ type: 'bonus', seat, sound: 'draw', text: '+1' });
  }

  /** Die nächste Frage kommt von seat, oder, wenn dort keine Karten mehr sind, vom Nächsten links. g: Gruppe, die gleich wieder gewählt ist. */
  function pass(state, seat, ctx, g = null) {
    state.wahl = null; state.karte = null; state.bitte = false; state.opfer = null;
    if (state.danke && (seat !== state.danke.seat || !state.hands[seat].length)) state.danke = null;      // wer nicht mehr dran ist, hat sich längst bedankt
    const empty = state.stock.length ? state.hands.findIndex((h) => !h.length) : -1; if (empty >= 0) { state.frage = null; take(state, empty, seat, g, ctx); return; }      // mit leerer Hand wird gleich nachgezogen
    state.frage = null; state.folgt = null; state.gleiche = null;
    if (openGroups(state).length === 0) { state.phase = 'end'; state.turn = null; state.grund = 'alle'; return; }
    if (state.regeln.ende === 'leer' && state.hands.some((h) => !h.length)) { state.phase = 'end'; state.turn = null; state.grund = 'leer'; return; }
    if (state.fragen >= state.grenze) { share(state); state.phase = 'end'; state.turn = null; state.grund = 'bremse'; return; }
    state.phase = state.regeln.blind ? 'ziehen' : 'frage'; state.turn = state.hands[seat].length ? seat : nextWith(state, seat);
    if (state.regeln.blind) { if (!askable(state, state.turn).length) { share(state); state.phase = 'end'; state.turn = null; state.grund = 'bremse'; } else aim(state); return; }
    if (g !== null && state.turn === seat && count(state.hands[seat], g) % 4) choose(state, seat, g);
  }

  function ask(state, seat, g, card, to, ctx) {
    const forgot = state.regeln.ansagen ? complete(state.hands[seat]) : [];
    if (forgot.length) { layDown(state, seat, forgot[0], (seat + 1) % size(state), ctx, true); return; }      // nicht angesagt: Das Quartett zählt, der Zug ist weg
    if (state.danke) {                                                                      // nicht bedankt: Die Karten gehen zurück, der Zug ist weg
      const { from, cards } = state.danke; learn(state, (m, c) => (cards.includes(c) ? bit(from) : m)); for (const c of cards) state.min[seat][groupOf(c)] = Math.max(0, state.min[seat][groupOf(c)] - 1); state.min[from][groupOf(cards[0])] = Math.max(cards.length, state.min[from][groupOf(cards[0])]);
      state.hands[seat] = state.hands[seat].filter((c) => !cards.includes(c)); state.hands[from].push(...cards); state.phase = 'vergessen'; state.wahl = null; state.karte = null; state.neu = { seat: from, cards, von: seat }; state.fragen += 1; state.serie = null;
      ctx.emit({ type: 'say', seat: from, sound: 'bust', text: { de: 'Wie sagt man da?', en: 'What do you say?' } }); return;
    }
    const polite = magic(state) && state.bitte; const rude = magic(state) && !state.bitte; state.bitte = false;
    state.frage = { by: seat, to, g, card, ...(rude ? { grob: true } : {}) }; state.phase = 'gefragt'; state.karte = null; state.neu = null; state.fragen += 1; learnAsk(state);
    const what = card ? monster(card)[0] : null; const [de, en] = polite ? [', bitte', ', please'] : ['', ''];
    ctx.emit({ type: 'say', seat, sound: 'bid', text: card ? { de: `${s(to)}, hast du ${what}${de}?`, en: `${s(to)}, got ${what}${en}?` } : { de: `${s(to)}, hast du ${LETTERS[g]}${de}?`, en: `${s(to)}, any ${LETTERS[g]}${en}?` } });
  }

  function answer(state, ctx) {
    const { by, to, g, card, grob } = state.frage;
    if (grob) { state.treffer = []; state.phase = 'antwort'; state.serie = { by, n: 0 }; ctx.emit({ type: 'say', seat: to, sound: 'pass', text: { de: 'Wie heißt das Zauberwort?', en: 'What’s the magic word?' } }); return; }
    const cards = (card ? [card] : cardsOf(g)).filter((c) => state.hands[to].includes(c));
    if (state.regeln.eine && cards.length > 1) { state.min[to][g] = Math.max(2, state.min[to][g]); state.phase = 'geben'; return; }
    hand(state, cards, false, ctx);
  }
  /** Die Karten wechseln den Besitzer, oder es gibt ein Nein. */
  function hand(state, cards, chosen, ctx) {
    const { by, to, g, card } = state.frage;
    learnAnswer(state, cards, chosen); state.hands[to] = state.hands[to].filter((c) => !cards.includes(c)); state.hands[by].push(...cards); state.treffer = cards; state.phase = 'antwort';
    const run = state.serie?.by === by ? state.serie.n : 0; state.serie = { by, n: cards.length ? run + 1 : 0 }; if (state.serie.n === 5) state.riecher = (state.riecher || 0) | 1 << by; if (state.serie.n === 10) state.kenner = [...(state.kenner || []), by];   // zehn Treffer hintereinander
    if (cards.length) {
      state.neu = { seat: by, cards, von: to };
      ctx.emit({ type: 'say', seat: to, sound: 'take', text: ctx.rng.pick([{ de: 'Hier, bitte!', en: 'Here you go!' }, { de: 'Na gut …', en: 'Oh, fine …' }, { de: 'Erwischt!', en: 'You got me!' }]) });
      ctx.emit({ type: 'bonus', seat: by, sound: 'truth', text: `+${cards.length > 1 ? `${cards.length} ${LETTERS[g]}` : code(cards[0])}` });
    } else ctx.emit({ type: 'say', seat: to, sound: 'pass', text: ctx.rng.pick([{ de: 'Nein!', en: 'No!' }, { de: 'Hab ich nicht!', en: 'I have not!' }, { de: 'Leider nein!', en: 'Sorry, no!' }]) });
  }

  /** Nach der Antwort: vielleicht ziehen, vielleicht ein Quartett ablegen, dann weiterfragen oder abgeben. */
  function afterAnswer(state, ctx) {
    const { by, to, g, card, grob } = state.frage; const hit = state.treffer.length > 0; const { weiter, danach } = state.regeln; const left = (by + 1) % size(state);
    const next = hit ? (weiter ? by : left) : danach === 'gefragt' ? to : left; if (hit && weiter && state.regeln.zauber === 'beides') state.danke = { seat: by, from: to, cards: state.treffer }; state.treffer = null; state.neu = null;
    if (!hit && !grob && state.stock.length) {
      const top = state.stock.at(-1); const lucky = state.regeln.glueck && (card ? top === card : groupOf(top) === g); take(state, by, lucky ? by : next, lucky ? g : null, ctx);
      if (lucky) { learn(state, (m, c) => (c === top ? bit(by) : m)); state.min[by][g] = Math.min(4, state.min[by][g] + 1); state.glueck = true; ctx.emit({ type: 'bonus', seat: by, sound: 'truth', text: { de: 'Glück gehabt!', en: 'Lucky you!' } }); }
    } else finishMove(state, by, next, hit && weiter ? g : null, ctx);      // meistens fragt man in derselben Gruppe weiter
  }
  /** seat hat eine Karte bekommen oder gezogen: Ist jetzt ein Quartett voll? */
  function finishMove(state, seat, next, g, ctx) {
    const [done] = state.regeln.ansagen ? [] : complete(state.hands[seat]); if (done !== undefined) layDown(state, seat, done, next, ctx); else pass(state, next, ctx, g);
  }

  /** Quartette ziehen: seat nimmt die k-te verdeckte Karte von state.opfer. Die Reihenfolge dort ist jedes Mal neu gemischt. */
  function drawBlind(state, seat, k, ctx) {
    const from = state.opfer; const card = kit.shuffle(state.hands[from], ctx.rng)[k]; learnBlind(state, seat, from, card); state.hands[from] = state.hands[from].filter((c) => c !== card); state.hands[seat].push(card);
    state.fragen += 1; state.phase = 'zieht'; state.zieher = seat; state.folgt = (seat + 1) % size(state); state.gleiche = null; state.neu = { seat, cards: [card], von: from }; ctx.emit({ type: 'bonus', seat, sound: 'draw', text: '+1' });
  }

  /** Das Quartett wandert zu seinem Besitzer. Nach dem Geben können es mehrere sein. */
  function store(state, ctx) {
    if (state.fertig) { state.laid[state.fertig.seat].push(state.fertig.g); state.fertig = null; }
    const next = state.folgt ?? state.turn;
    if (!state.regeln.ansagen) for (let i = 0; i < size(state); i++) { const [g] = complete(state.hands[i]); if (g !== undefined) { layDown(state, i, g, next, ctx); return; } }
    pass(state, next, ctx);
  }

  /* ---------------------------------------------------------------- */
  /* Trumpf                                                             */
  /* ---------------------------------------------------------------- */
  function setupTrumpf(state, cards, ctx) {
    const n = ctx.players; const each = Math.floor(cards.length / n);
    cards.forEach((c, i) => { if (i < each * n) state.hands[(ctx.dealer + 1 + i) % n].push(c); else state.haufen.push(c); });
    // alt: So viele Karten vorn im Stapel hat noch niemand gesehen. Gewonnene kommen offen und in fester Reihenfolge nach hinten.
    Object.assign(state, { phase: 'wahl', alt: state.hands.map((h) => h.length), blind: state.haufen.length, tisch: [], wert: null, wert2: null, vor: null, zuletzt: null, sieger: null, duell: null, stiche: 0, letzter: null, beute: state.hands.map(() => []), gewaehlt: 0, gelegt: state.hands.map(() => null), sonder: null });
  }
  const better = (state, k, a, b) => (VALUES[k].low && state.regeln.mief ? a < b : a > b);
  const inStich = (state) => (state.duell || state.hands.map((_, i) => i)).filter((i) => state.hands[i].length);
  /** So viele Karten vorn im eigenen Stapel hat man auf der Hand: eine, mit Hausregel drei. */
  const reach = (state, i) => Math.min(state.regeln.auswahl || 1, state.hands[i].length);
  /** Alle Karten eines Spielers, auch die beiseitegelegten. */
  const owned = (state, i) => state.hands[i].length + (state.beute?.[i].length || 0);
  /** Obergrenze für die Stiche. 0 heißt: bis einer alles hat, nur eine Notbremse bleibt. */
  const limit = (state) => state.regeln.schluss || (state.regeln.auswahl > 1 ? LONG3 : LONG);

  /** Welche dieser Karten gewinnen den Stich? ks sind ein oder zwei Werte. Mehrere heißt Gleichstand, clear: Es liegt wirklich eine vorn. */
  function judge(state, cards, ks) {
    let list = cards; let special = null;
    if (state.regeln.monster && cards.includes(MONSTER)) { const ones = cards.filter((c) => memberOf(c) === 0); if (!ones.length) return { best: [MONSTER], special: 'monster', clear: true }; list = ones; special = 'eins'; }
    const tops = ks.map((k) => list.filter((c) => !list.some((x) => better(state, k, value(x, k), value(c, k)))));
    const both = tops[0].filter((c) => tops.every((t) => t.includes(c))); return both.length ? { best: both, special, clear: true } : { best: list.filter((c) => tops.some((t) => t.includes(c))), special, clear: false };
  }

  /** seat nennt den Wert k (und k2). Mit drei Karten auf der Hand suchen die anderen jetzt ihre aus, sonst wird gleich verglichen. */
  function call(state, seat, k, k2, ctx) {
    state.wert = k; state.wert2 = k2; state.vor = null; const card = state.hands[seat][state.gewaehlt || 0];
    const said = [k, k2].filter((x) => x !== null).map((x) => [`${VALUES[x].name.de} ${value(card, x)}`, `${VALUES[x].name.en} ${value(card, x)}`]);
    ctx.emit({ type: 'say', seat, sound: 'bid', text: { de: `${said.map((x) => x[0]).join(', ')}!`, en: `${said.map((x) => x[1]).join(', ')}!` } });
    if ((state.regeln.auswahl || 1) === 1) { compare(state, ctx); return; }
    state.gelegt = state.hands.map((_, i) => (i === seat ? state.gewaehlt : inStich(state).includes(i) && state.hands[i].length === 1 ? 0 : null)); state.phase = 'legen'; if (!picking(state).length) compare(state, ctx);
  }
  /** Wer muss noch eine Karte aussuchen? */
  const picking = (state) => inStich(state).filter((i) => state.gelegt[i] === null);

  function compare(state, ctx) {
    const seat = state.turn; const n = size(state); const who = inStich(state).sort((a, b) => (a - seat + n) % n - (b - seat + n) % n); const ks = [state.wert, state.wert2 ?? null].filter((x) => x !== null);
    state.stiche += 1; state.phase = 'vergleich';
    state.tisch = who.map((i) => { const k = state.gelegt?.[i] || 0; if (k < state.alt[i]) state.alt[i] -= 1; return { seat: i, card: state.hands[i].splice(k, 1)[0] }; });
    const { best, special, clear } = judge(state, state.tisch.map((t) => t.card), ks); const winners = state.tisch.filter((t) => best.includes(t.card)).map((t) => t.seat);
    state.sieger = state.regeln.gleich === 'ansager' && clear ? winners.slice(0, 1) : winners;      // tisch beginnt beim Ansager, er steht also bei Gleichstand vorn
    state.sonder = special; state.uneins = !clear; state.gewaehlt = 0; state.gelegt = state.hands.map(() => null); ctx.emit({ type: 'flip' });
  }

  /** Wer hatte den schlechtesten Wert? Bei gleich schlechten, wer nach dem Ansager zuerst kommt. */
  function worst(state) {
    const list = state.tisch.slice(1).concat(state.tisch[0]); const k = state.wert; return list.reduce((a, b) => (better(state, k, value(a.card, k), value(b.card, k)) ? b : a)).seat;
  }

  function collect(state, ctx) {
    const seat = state.turn; const cards = state.tisch.map((t) => t.card); let win = state.sieger.length === 1 ? state.sieger[0] : null; const tied = state.sieger; let text = null; const last = worst(state);
    state.zuletzt = state.regeln.zwei ? [state.wert, state.wert2] : state.wert; state.letzter = { winner: win, cards: state.tisch, wert: state.wert, ...(state.wert2 != null ? { wert2: state.wert2 } : {}) }; state.haufen.push(...cards); state.tisch = [];
    if (win === null) {
      // Gleichstand: Die Karten bleiben liegen. Kann keiner der Beteiligten weiterspielen, gehört der Haufen dem, der angesagt hat.
      const able = tied.filter((i) => state.hands[i].length); const all = state.hands.filter((h) => h.length).length;
      if (state.regeln.gleich === 'stechen') { state.duell = able.length > 1 ? able : null; if (able.length < 2) win = able[0] ?? (tied.includes(seat) ? seat : tied[0]); } else if (all < 2) { const i = state.hands.findIndex((h) => h.length); win = i >= 0 ? i : tied.includes(seat) ? seat : tied[0]; }
      if (win === null) ctx.emit({ type: 'bonus', seat: tied[0], sound: 'close', text: state.uneins ? { de: 'Bleibt liegen!', en: 'It stays!' } : { de: 'Gleichstand!', en: 'A tie!' } }); else text = { de: 'Der Haufen!', en: 'The pile!' };
    }
    state.zug = win === null ? null : { seat: win, n: state.zug?.seat === win ? state.zug.n + 1 : 1 }; if (state.zug?.n === 4) state.siegeszug = (state.siegeszug || 0) | 1 << win;
    if (win !== null) {
      if (state.blind) text = { de: `${state.blind} Karten extra!`, en: `${state.blind} extra cards!` };
      const n = state.haufen.length; if (state.regeln.beiseite) state.beute[win].push(...state.haufen); else { state.hands[win].push(...state.haufen); state.alt[win] += state.blind; } state.haufen = []; state.duell = null;
      state.blind = 0;                                                                 // die übrigen Karten vom Geben hat noch niemand gesehen
      ctx.emit({ type: 'trick', seat: win, value: n }); if (text) ctx.emit({ type: 'bonus', seat: win, text });
    }
    state.sieger = null; state.wert = null; state.wert2 = null; state.sonder = null; state.uneins = false; const left = state.hands.filter((h) => h.length).length;
    if (left < 2 || state.stiche >= limit(state)) { state.phase = 'end'; state.turn = null; state.grund = left < 2 ? 'alle' : 'grenze'; return; }
    state.phase = 'wahl';
    if (state.duell) state.turn = state.duell.includes(seat) ? seat : state.duell[0]; else { const next = state.regeln.ansage === 'reihum' ? (seat + 1) % size(state) : state.regeln.ansage === 'verlierer' ? last : win ?? seat; state.turn = state.hands[next].length ? next : nextWith(state, next); }
  }

  /** So viele andere Monster im Spiel haben einen besseren Wert als diese Karte. */
  const beatenBy = (state, card, k) => (state.regeln.monster && card === MONSTER ? state.cards.filter((c) => memberOf(c) === 0) : state.cards.filter((c) => c !== card && (better(state, k, value(c, k), value(card, k)) || (state.regeln.monster && c === MONSTER && memberOf(card))))).length;
  /** „130 km/h“, „1 Jahr“ */
  const measure = (n, k) => { const u = (n === 1 && VALUES[k].one) || VALUES[k].unit; return { de: `${n}${u?.de || ''}`, en: `${n}${u?.en || ''}` }; };
  const valueText = (card, k) => { const v = VALUES[k].name; const m = measure(value(card, k), k); return { de: `${v.de} ${m.de}`, en: `${v.en} ${m.en}` }; };

  /* ---------------------------------------------------------------- */
  /* Texte: Sammeln                                                    */
  /* ---------------------------------------------------------------- */
  const what = (frage) => (frage.card ? { de: full(frage.card), en: full(frage.card) } : { de: `Gruppe ${LETTERS[frage.g]}`, en: `group ${LETTERS[frage.g]}` });

  /** Ein falscher Versuch hat den Zug gekostet. Den Grund setzt der Tisch bei dem, der ihn gemacht hat, selbst ein. */
  const fouled = (state, seat) => (state.turn === seat ? { de: 'Foul! Dein Zug ist vorbei', en: 'Foul! Your turn is over' } : { de: `Foul! Der Zug von ${s(state.turn)} ist vorbei`, en: `Foul! The turn of ${s(state.turn)} is over` });

  function promptSammeln(state, seat) {
    const { phase, turn, frage, fertig, wahl, karte } = state; const mine = turn === seat && phase === 'frage';
    if (phase === 'end') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'start') return { de: 'Wer schon ein Quartett hat, legt es ab', en: 'Anyone dealt a quartet lays it down' };
    if (phase === 'quartett') {
      const [de, en] = GROUPS[fertig.g]; const me = fertig.seat === seat;
      if (fertig.note) return me ? { de: 'Nicht angesagt! Das Quartett zählt, aber dein Zug ist vorbei', en: 'Not announced! The quartet counts, but your turn is over' } : { de: `${s(fertig.seat)} hat das Ansagen vergessen, der Zug ist vorbei`, en: `${s(fertig.seat)} forgot to announce, the turn is over` };
      return me ? { de: `Quartett! Alle ${de} gehören dir`, en: `Quartet! All the ${en} are yours` } : { de: `Quartett! ${s(fertig.seat)} hat alle ${de}`, en: `Quartet! ${s(fertig.seat)} has all the ${en}` };
    }
    if (phase === 'gefragt') { const { by, to } = frage; const x = what(frage); return by === seat ? { de: `Du fragst ${s(to)} nach ${x.de}`, en: `You ask ${s(to)} for ${x.en}` } : to === seat ? { de: `${s(by)} fragt dich nach ${x.de}`, en: `${s(by)} asks you for ${x.en}` } : { de: `${s(by)} fragt ${s(to)} nach ${x.de}`, en: `${s(by)} asks ${s(to)} for ${x.en}` }; }
    if (phase === 'antwort') {
      const { by, to } = frage; if (frage.grob) return by === seat ? { de: 'Das Bitte hat gefehlt! Dein Zug ist vorbei', en: 'You forgot to say please! Your turn is over' } : { de: `${s(by)} hat nicht Bitte gesagt und bekommt nichts`, en: `${s(by)} did not say please and gets nothing` };
      const n = state.treffer.length; const x = n > 1 ? cardsText(n) : n ? what({ card: state.treffer[0] }) : what(frage);
      if (n) return by === seat ? { de: `Treffer! ${s(to)} gibt dir ${x.de}`, en: `Yes! ${s(to)} gives you ${x.en}` } : to === seat ? { de: `Du gibst ${s(by)} ${x.de}`, en: `You give ${s(by)} ${x.en}` } : { de: `${s(to)} gibt ${s(by)} ${x.de}`, en: `${s(to)} gives ${s(by)} ${x.en}` };
      const none = frage.card ? { de: `hat ${x.de} nicht`, en: `does not have ${x.en}` } : { de: `hat nichts aus ${x.de}`, en: `has nothing from ${x.en}` };
      return to === seat ? { de: frage.card ? `Du hast ${x.de} nicht` : `Du hast nichts aus ${x.de}`, en: frage.card ? `You do not have ${x.en}` : `You have nothing from ${x.en}` } : { de: `${s(to)} ${none.de}`, en: `${s(to)} ${none.en}` };
    }
    if (phase === 'geben') { const { by, to, g } = frage; return to === seat ? { de: `Welche Karte aus ${LETTERS[g]} gibst du ${s(by)}?`, en: `Which card from ${LETTERS[g]} do you give ${s(by)}?` } : { de: `${s(to)} hat mehrere aus ${LETTERS[g]} und sucht eine aus`, en: `${s(to)} has several from ${LETTERS[g]} and picks one` }; }
    if (phase === 'vergessen') { const { seat: from, cards, von } = state.neu; const x = cards.length > 1 ? cardsText(cards.length) : what({ card: cards[0] }); return von === seat ? { de: `Danke vergessen! ${x.de} ${cards.length > 1 ? 'gehen' : 'geht'} zurück`, en: `You forgot to say thank you! ${x.en} ${cards.length > 1 ? 'go' : 'goes'} back` } : { de: `${s(von)} hat das Danke vergessen, ${s(from)} bekommt ${x.de} zurück`, en: `${s(von)} forgot to say thank you, ${s(from)} gets ${x.en} back` }; }
    if (phase === 'ziehen') {
      const from = state.opfer; if (turn !== seat) return from === null ? { de: `${s(turn)} überlegt, bei wem es eine Karte gibt`, en: `${s(turn)} decides where to draw a card` } : { de: `${s(turn)} zieht eine Karte von ${s(from)}`, en: `${s(turn)} draws a card from ${s(from)}` };
      return from === null ? { de: 'Bei wem ziehst du eine Karte?', en: 'Whose card do you draw?' } : { de: `Zieh eine Karte von ${s(from)}`, en: `Draw a card from ${s(from)}` };
    }
    if (phase === 'zieht' && state.regeln.blind) {
      const { zieher, neu } = state; if (!neu) return { de: `${s(zieher)} hat eine Karte gezogen`, en: `${s(zieher)} has drawn a card` }; const x = neu.cards.length ? full(neu.cards[0]) : '';
      return zieher === seat ? { de: `Du ziehst ${x}`, en: `You draw ${x}` } : neu.von === seat ? { de: `${s(zieher)} zieht dir ${x} weg`, en: `${s(zieher)} takes your ${x}` } : { de: `${s(zieher)} zieht eine Karte von ${s(neu.von)}`, en: `${s(zieher)} draws a card from ${s(neu.von)}` };
    }
    if (phase === 'zieht') {
      const who = state.zieher; if (state.glueck) { const x = full(state.neu.cards[0]); return who === seat ? { de: `Glück gehabt: Du ziehst ${x} und fragst weiter!`, en: `Lucky you: you draw ${x} and ask again!` } : { de: `${s(who)} zieht ${x} und fragt weiter`, en: `${s(who)} draws ${x} and asks again` }; }
      if (who !== seat) return { de: `${s(who)} zieht eine Karte`, en: `${s(who)} draws a card` };
      const [card] = state.neu.cards; const x = full(card); return frage?.card === card ? { de: `Glück gehabt: Du ziehst ${x}!`, en: `Lucky you: you draw ${x}!` } : { de: `Du ziehst ${x}`, en: `You draw ${x}` };
    }
    if (phase === 'foul') return fouled(state, seat);
    if (!mine) return { de: `${s(turn)} ist dran und überlegt`, en: `${s(turn)} is up and thinking` };
    if (state.regeln.ansagen && complete(state.hands[seat]).length) return { de: 'Du hast ein Quartett. Sag es an, bevor du fragst!', en: 'You have a quartet. Announce it before you ask!' };
    if (wahl === null) return { de: 'Du bist dran: Wähle eine Gruppe', en: 'Your turn: choose a group' };
    if (!state.regeln.genau) return { de: `Wen fragst du nach Gruppe ${LETTERS[wahl]}?`, en: `Who do you ask for group ${LETTERS[wahl]}?` };
    return karte ? { de: `Wen fragst du nach ${full(karte)}?`, en: `Who do you ask for ${full(karte)}?` } : { de: `Welche Karte aus ${LETTERS[wahl]} willst du haben?`, en: `Which card from ${LETTERS[wahl]} do you want?` };
  }

  /** Einsteigerhilfe. Sie benutzt nur, was dieser Sitz aus Fragen, Antworten und dem eigenen Blatt schließen kann. */
  function tipSammeln(state, seat) {
    const { phase, turn, wahl, karte, frage, fertig } = state;
    if (phase === 'gefragt' && frage.card) return joke(frage.card);
    if (phase === 'quartett') return joke(cardsOf(fertig.g)[(state.fragen + fertig.g) % 4]);
    if (phase === 'geben' && frage.to === seat) return { de: 'Die Karte sehen alle. Behalte lieber, was noch niemand bei dir vermutet.', en: 'Everyone sees the card. Better keep the ones nobody suspects you of holding.' };
    if (phase === 'ziehen' && turn === seat) { const own = [...LETTERS].map((_, g) => count(state.hands[seat], g)); const most = Math.max(...own); return state.opfer === null && most > 1 ? { de: `Aus ${LETTERS[own.indexOf(most)]} hast du schon ${most}. Zieh dort, wo du den Rest vermutest.`, en: `You already have ${most} from ${LETTERS[own.indexOf(most)]}. Draw where you suspect the rest.` } : { de: 'Vier Karten einer Gruppe sind ein Quartett. Das legst du sofort ab.', en: 'Four cards of a group are a quartet. You lay it down at once.' }; }
    if (phase !== 'frage' || turn !== seat) return null;
    if (state.danke) return { de: 'Du hast etwas bekommen. Tipp auf „Danke“, bevor du wieder fragst.', en: 'You were given something. Tap “Thank you” before you ask again.' };
    if (magic(state) && !state.bitte && (wahl === null || state.karte)) return { de: 'Vor jeder Frage gehört das Zauberwort. Tipp auf „Bitte“.', en: 'Every question needs the magic word. Tap “Please”.' };
    if (state.regeln.ansagen && complete(state.hands[seat]).length) return { de: 'Fragst du vorher weiter, ist dein Zug vorbei.', en: 'If you ask first, your turn ends.' };
    const m = denken(state, seat);
    if (wahl === null) {
      const sure = safeAsks(state, seat)[0]; if (sure) return { de: `Du weißt schon etwas: ${s(sure.who)} hat ${full(sure.card)}.`, en: `You already know something: ${s(sure.who)} has ${full(sure.card)}.` };
      if (state.regeln.jede) return { de: 'Tipp eine deiner Karten an oder unten eine Gruppe, von der du noch nichts hast.', en: 'Tap one of your cards, or a group below of which you hold nothing yet.' };
      return { de: 'Tipp eine deiner Karten an. Fragen darfst du nur nach Gruppen, von denen du selbst etwas hast.', en: 'Tap one of your cards. You may only ask for groups of which you hold something yourself.' };
    }
    const collects = askable(state, seat).find((i) => state.min[i][wahl] > cardsOf(wahl).filter((c) => m[at(state, c)] === bit(i)).length);
    if (karte) {
      const x = m[at(state, karte)]; const who = holder(state, x);
      if (typeof who === 'number') return { de: `${s(who)} hat ${code(karte)} ganz sicher.`, en: `${s(who)} has ${code(karte)} for sure.` };
      if (who === 'stapel') return { de: `${code(karte)} liegt noch im Stapel. Die hat gerade niemand.`, en: `${code(karte)} is still in the stock. Nobody has it.` };
      const not = askable(state, seat).filter((i) => !(x & bit(i))); if (not.length) return { de: `${not.map(s).join(' und ')} ${not.length > 1 ? 'haben' : 'hat'} ${code(karte)} nicht, das steht fest.`, en: `${not.map(s).join(' and ')} ${not.length > 1 ? 'do' : 'does'} not have ${code(karte)}, that is certain.` };
    }
    if (collects !== undefined) return state.regeln.jede ? { de: `${s(collects)} hat sicher eine Karte aus Gruppe ${LETTERS[wahl]}.`, en: `${s(collects)} is sure to hold a card of group ${LETTERS[wahl]}.` } : { de: `${s(collects)} hat selbst nach Gruppe ${LETTERS[wahl]} gefragt, hat also eine Karte davon.`, en: `${s(collects)} asked for group ${LETTERS[wahl]}, so there is a card of it over there.` };
    return karte || !state.regeln.genau ? { de: 'Deine Frage hören alle. Sie wissen dann, dass du diese Gruppe sammelst.', en: 'Everyone hears your question and knows that you collect this group.' } : { de: 'In der Mitte liegt, was dir fehlt. Tipp an, was du haben willst.', en: 'The middle shows what you are missing. Tap the one you want.' };
  }

  /** Merkzettel oben am Tisch: wer hat was, soweit sicher. Ohne Spielhilfe fehlt er (assist). */
  function notes(state, seat) {
    if (seat < 0 || !state.hands[seat].length) return []; let de = 'noch nichts sicher'; let en = 'nothing certain yet';
    if (state.phase === 'frage' && state.turn === seat && state.wahl !== null && missing(state, seat, state.wahl).length) {
      const m = denken(state, seat); const people = askable(state, seat);
      const list = missing(state, seat, state.wahl).map((c) => {
        const x = m[at(state, c)]; const who = holder(state, x); const not = people.filter((i) => !(x & bit(i))).map(s).join(', ');
        return [typeof who === 'number' ? [s(who), s(who)] : who === 'stapel' ? ['im Stapel', 'in the stock'] : not ? [`nicht ${not}`, `not ${not}`] : ['?', '?']].map(([a, b]) => [`${code(c)} ${a}`, `${code(c)} ${b}`])[0];
      });
      de = list.map((x) => x[0]).join(' · '); en = list.map((x) => x[1]).join(' · ');
    } else { const all = safeAsks(state, seat); const sure = all.slice(0, 3).map(({ card, who }) => `${code(card)} ${s(who)}`).join(' · '); if (sure) de = en = `${sure}${all.length > 3 ? ` +${all.length - 3}` : ''}`; }
    return [{ label: { de: 'Merkzettel', en: 'Notes' }, value: { de, en }, assist: true }];
  }

  function explainSammeln(state, seat, id) {
    const [verb, arg] = id.split(':'); const hand = state.hands[seat]; const m = denken(state, seat);
    if (verb === 'quartett') return { de: 'sonst ist dein Zug vorbei', en: 'otherwise your turn ends' };
    if (verb === 'bitte') return { de: 'ohne das Zauberwort bekommst du nichts', en: 'without the magic word you get nothing' };
    if (verb === 'danke') return { de: 'sonst wandert die Karte zurück', en: 'otherwise the card goes back' };
    if (verb === 'gib') return holder(state, state.wer[at(state, arg)]) === seat ? { de: 'von der wissen die anderen schon', en: 'the others know about that one already' } : { de: 'so behältst du die anderen', en: 'that way you keep the others' };
    if (verb === 'bei') return { de: 'dort stecken wahrscheinlich die meisten Karten, die dir fehlen', en: 'that is probably where most of your missing cards are' };
    if (verb === 'zieh') return { de: 'von hinten sehen alle gleich aus', en: 'they all look the same from behind' };
    if (verb === 'gruppe' && !hand.some((c) => groupOf(c) === Number(arg))) return { de: 'dort weißt du mehr als bei deinen eigenen Gruppen', en: 'you know more about these than about your own groups' };
    if (verb === 'wahl' || verb === 'gruppe') {
      const g = verb === 'gruppe' ? Number(arg) : groupOf(arg); const n = count(hand, g); if (state.wahl === g) return { de: 'eine andere Gruppe ist gerade besser', en: 'another group is better right now' };
      if (missing(state, seat, g).some((c) => typeof holder(state, m[at(state, c)]) === 'number')) return { de: 'davon weißt du sicher, wo etwas steckt', en: 'you know for sure where one of them is' };
      return n === 3 ? { de: 'da fehlt dir nur noch eine Karte', en: 'you only need one more card' } : n === 2 ? { de: 'davon hast du schon zwei', en: 'you already have two of them' } : askable(state, seat).some((i) => state.min[i][g] > 0) ? { de: 'danach hat schon jemand gefragt', en: 'somebody already asked for these' } : { de: 'irgendwo musst du ja anfangen', en: 'you have to start somewhere' };
    }
    if (verb === 'karte') {
      const x = m[at(state, arg)]; const who = holder(state, x); const maybe = askable(state, seat).filter((i) => x & bit(i));
      if (typeof who === 'number') return { de: `die hat sicher ${s(who)}`, en: `${s(who)} has it for sure` };
      if (maybe.length === 2 && size(state) > 3) return { de: 'die können nur noch zwei haben', en: 'only two players can still have it' };
      return { de: 'die fehlt dir noch', en: 'you still need it' };
    }
    const to = Number(arg); const c = state.karte; const g = state.wahl;
    if (c && m[at(state, c)] === bit(to)) return { de: 'da steckt sie sicher', en: 'it is there for sure' };
    if (state.min[to][g] > 0) return { de: 'von dort kam selbst eine Frage nach dieser Gruppe', en: 'a question about this group came from there' };
    const most = Math.max(...askable(state, seat).map((i) => state.hands[i].length));
    return state.hands[to].length === most && askable(state, seat).some((i) => state.hands[i].length < most) ? { de: 'dort sind die meisten Karten', en: 'that is where the most cards are' } : { de: 'dort könnte sie gut sein', en: 'it may well be there' };
  }

  /* ---------------------------------------------------------------- */
  /* Texte: Trumpf                                                     */
  /* ---------------------------------------------------------------- */
  /** open: Der gesperrte Wert darf im Satz stehen. Ohne Spielhilfe muss man ihn sich selbst merken. */
  function promptTrumpf(state, seat, open = true) {
    const { phase, turn, wert, sieger, tisch, duell } = state;
    if (phase === 'end') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'vergleich') {
      const v = VALUES[wert].name; const best = tisch.find((t) => t.seat === sieger[0]); const name = monster(best.card)[0]; const x = value(best.card, wert); const who = sieger[0] === seat ? { de: 'dir', en: 'you' } : { de: s(sieger[0]), en: s(sieger[0]) };
      if (state.sonder === 'monster') return { de: `${name} schlägt alles! Der Stich gehört ${who.de}`, en: `${name} beats everything! The trick goes to ${who.en}` };
      if (state.sonder === 'eins' && sieger.length === 1) return { de: `Nur eine Karte mit der 1 schlägt ${monster(MONSTER)[0]}: Stich für ${sieger[0] === seat ? 'dich' : s(sieger[0])}`, en: `Only a card number 1 beats ${monster(MONSTER)[0]}: ${who.en} ${sieger[0] === seat ? 'take' : 'takes'} the trick` };
      if (state.wert2 != null) { const w = VALUES[state.wert2].name; return sieger.length > 1 ? { de: `${v.de} und ${w.de}: Niemand liegt in beiden vorn`, en: `${v.en} and ${w.en}: nobody leads in both` } : sieger[0] === seat ? { de: `${name} liegt bei ${v.de} und ${w.de} vorn. Dein Stich!`, en: `${name} leads in ${v.en} and ${w.en}. Your trick!` } : { de: `${name} von ${s(sieger[0])} liegt bei ${v.de} und ${w.de} vorn`, en: `${name} of ${s(sieger[0])} leads in ${v.en} and ${w.en}` }; }
      if (sieger.length > 1) return state.regeln.gleich === 'stechen' ? { de: `${v.de}: Gleichstand bei ${x}! Jetzt wird gestochen`, en: `${v.en}: a tie at ${x}! Now for the play-off` } : { de: `${v.de}: Gleichstand bei ${x}! Die Karten bleiben liegen`, en: `${v.en}: a tie at ${x}! The cards stay on the table` };
      return sieger[0] === seat ? { de: `${v.de}: ${name} gewinnt mit ${x} für dich!`, en: `${v.en}: ${name} wins it for you with ${x}!` } : { de: `${v.de}: ${name} von ${s(sieger[0])} gewinnt mit ${x}`, en: `${v.en}: ${name} wins for ${s(sieger[0])} with ${x}` };
    }
    if (phase === 'foul') return fouled(state, seat);
    if (phase === 'legen') {
      const named = [wert, state.wert2].filter((x) => x != null).map((k) => [`${VALUES[k].name.de} ${value(calling(state), k)}`, `${VALUES[k].name.en} ${value(calling(state), k)}`]); const de = named.map((x) => x[0]).join(' und '); const en = named.map((x) => x[1]).join(' and ');
      return picking(state).includes(seat) ? { de: `${de}: Welche Karte legst du dagegen?`, en: `${en}: which card do you put against it?` } : { de: `${de}: Die anderen suchen ihre Karte aus`, en: `${en}: the others pick their cards` };
    }
    if (turn === seat && state.regeln.zwei && open) { const no = blocked(state).map((k) => VALUES[k].name); return state.vor != null ? { de: `${VALUES[state.vor].name.de} und was noch?`, en: `${VALUES[state.vor].name.en} and what else?` } : no.length ? { de: `Nenn zwei Werte, nicht ${no.map((x) => x.de).join(' oder ')}`, en: `Name two values, not ${no.map((x) => x.en).join(' or ')}` } : { de: 'Nenn zwei Werte. In beiden musst du vorn liegen', en: 'Name two values. You have to lead in both' }; }
    if (turn === seat && open && blocked(state).length) { const v = VALUES[blocked(state)[0]].name; return { de: `Nenn einen Wert, ${v.de} ist gesperrt`, en: `Name a value, ${v.en} is blocked` }; }
    if (turn === seat) return duell ? { de: 'Stechen: Du nennst wieder einen Wert', en: 'Play-off: you name another value' } : { de: `Welcher Wert von ${monster(state.hands[seat][state.gewaehlt || 0])[0]} gewinnt?`, en: `Which value of ${monster(state.hands[seat][state.gewaehlt || 0])[0]} wins?` };
    return duell ? { de: `Stechen: ${s(turn)} nennt einen Wert`, en: `Play-off: ${s(turn)} names a value` } : { de: `${s(turn)} sucht einen Wert aus`, en: `${s(turn)} is choosing a value` };
  }
  /** Werte, die gerade gesperrt sind (Hausregel „Nie zweimal derselbe Wert“). */
  const blocked = (state) => (state.regeln.wechsel ? [state.zuletzt].flat().filter((k) => k != null) : []);
  /** Die Karte, mit der angesagt wurde oder gleich angesagt wird. */
  const calling = (state) => state.hands[state.turn][state.gewaehlt || 0];
  /** „nur drei andere Monster sind besser“ */
  const rivals = (n) => (n === 0 ? { de: 'kein anderes Monster ist besser', en: 'no other monster is better' } : n === 1 ? { de: 'nur ein anderes Monster ist besser', en: 'only one other monster is better' } : { de: `${n > 9 ? '' : 'nur '}${n} andere Monster sind besser`, en: `${n > 9 ? '' : 'only '}${n} other monsters are better` });
  /** „Größe geht hier von 17 bis 480 cm“: Jeder Stich stellt einen anderen Wert vor, egal, welche Karte oben liegt. Was gut ist, muss man selbst entscheiden. */
  function scaleOf(state, k) {
    const all = state.cards.map((c) => value(c, k)).sort((a, b) => a - b); const v = VALUES[k]; const low = v.low && state.regeln.mief; const u = v.dative || v.unit || { de: '', en: '' }; const top = all.at(-1); const mid = all[all.length / 2];
    return { de: `${v.name.de} geht hier von ${all[0]} bis ${top}${u.de}, etwa die Hälfte liegt unter ${mid}${u.de}.${low ? ' Der kleinste Wert gewinnt.' : ''}`, en: `${v.name.en} goes from ${all[0]} to ${top}${u.en} here, and about half of them are below ${mid}${u.en}.${low ? ' The lowest value wins.' : ''}` };
  }
  function tipTrumpf(state, seat) {
    const { phase, turn, sieger, tisch } = state;
    if (phase === 'vergleich') return joke(tisch.find((t) => t.seat === sieger[0]).card);
    if (phase === 'legen' && picking(state).includes(seat)) return { de: 'Reicht keine Karte, dann gib eine her, die auch sonst wenig taugt.', en: 'If none of them is good enough, give up one that is weak anyway.' };
    if (phase !== 'wahl' || seat < 0 || !state.hands[seat].length) return null; const card = state.hands[seat][state.gewaehlt || 0];
    if (turn !== seat) return joke(state.hands[seat][0]);
    if (state.regeln.monster && card === MONSTER) return { de: `${monster(card)[0]} schlägt jede Karte, nur nicht die mit der Nummer 1. Nenn irgendetwas.`, en: `${monster(card)[0]} beats every card except the ones with number 1. Name anything.` };
    let k = state.stiche % 5; while (blocked(state).includes(k)) k = (k + 1) % 5; return scaleOf(state, k);
  }

  /* ---------------------------------------------------------------- */
  /* Ansichten                                                         */
  /* ---------------------------------------------------------------- */
  const handZone = (state, i, cards) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards });
  const backs = (state, i) => hide(state.hands[i].length, `h${i}-`);

  function viewSammeln(state, seat) {
    const { phase, frage, fertig, neu, treffer, laid, stock } = state; const n = size(state); const mine = phase === 'frage' && state.turn === seat;
    // Woher kommt eine neue Karte? Vom Schild des Gebers oder vom Stapel, dorthin fliegt sie dann auch.
    const fresh = (c) => (neu && neu.seat === seat && neu.cards.includes(c) ? (neu.von === 'stapel' ? { from: 'stapel' } : { by: neu.von }) : {});
    const zones = state.hands.map((h, i) => handZone(state, i, i === seat ? sorted(h).map((c) => show(c, fresh(c))) : backs(state, i)));
    // Je Quartett liegt eine Karte beim Besitzer. Am eigenen Platz und zu zweit ist dafür kein Raum, dort nennt sie das Abzeichen.
    laid.forEach((l, i) => { if (l.length && i !== seat && n > 2) zones.push({ id: `quartette${i}`, kind: 'row', owner: i, label: { de: 'Quartette', en: 'Quartets' }, cards: l.map((g) => show(cardsOf(g)[0])) }); });
    if (phase === 'ziehen' && state.turn === seat && state.opfer !== null) { zones.push({ id: 'karten', kind: 'grid', slots: state.hands[state.opfer].length, lift: true, label: { de: `Karten von ${s(state.opfer)}`, en: `Cards of ${s(state.opfer)}` }, cards: hide(state.hands[state.opfer].length, 'z').map((c, k) => ({ ...c, slot: k })) }); zones[state.opfer].cards = []; }
    // Blind gezogen: Die beiden Beteiligten sehen die Karte, alle anderen nur, dass eine wandert
    if (phase === 'zieht' && state.regeln.blind && neu && neu.seat !== seat) zones.push({ id: 'gezogen', kind: 'row', label: { de: `Geht an ${s(neu.seat)}`, en: `Goes to ${s(neu.seat)}` }, cards: [neu.von === seat ? { id: `${kit.face(neu.cards[0])}.zug`, face: kit.face(neu.cards[0]) } : { id: '?zug', face: null }] });
    if (phase === 'zieht' && state.glueck && neu.seat !== seat) zones.push({ id: 'gezogen', kind: 'row', label: { de: `${s(neu.seat)} zieht`, en: `${s(neu.seat)} draws` }, cards: [{ id: `${kit.face(neu.cards[0])}.zug`, face: kit.face(neu.cards[0]) }] });
    if (phase === 'vergessen') { const cards = neu.cards.filter(() => neu.seat !== seat); if (cards.length) zones.push({ id: 'gezogen', kind: 'row', label: { de: `Zurück an ${s(neu.seat)}`, en: `Back to ${s(neu.seat)}` }, cards: cards.map((c) => ({ id: `${kit.face(c)}.zug`, face: kit.face(c) })) }); }
    if (mine && state.wahl !== null) zones.push({ id: 'fehlt', kind: 'row', label: { de: 'Das fehlt dir', en: 'What you are missing' }, cards: missing(state, seat, state.wahl).map((c) => show(c)) });
    if (phase === 'gefragt' || phase === 'geben' || phase === 'antwort') {
      // Die gefragte Karte liegt als Bild in der Mitte. Eine echte Kennung hat sie nur beim Fragenden, sonst gäbe es sie zweimal.
      const all = frage.card ? [frage.card] : cardsOf(frage.g); const hit = phase === 'antwort' && treffer.length; const cards = (hit ? treffer : all).filter((c) => !(hit && frage.by === seat));
      const id = (c) => (frage.by === seat && !state.hands[seat].includes(c) ? c : `${kit.face(c)}.frage`);
      if (cards.length) zones.push({ id: 'frage', kind: 'row', label: hit ? { de: `Geht an ${s(frage.by)}`, en: `Goes to ${s(frage.by)}` } : frage.by === seat ? { de: `${s(frage.to)}, hast du ${frage.card ? monster(frage.card)[0] : LETTERS[frage.g]}?`, en: `${s(frage.to)}, got ${frage.card ? monster(frage.card)[0] : LETTERS[frage.g]}?` } : { de: `${s(frage.by)} fragt`, en: `${s(frage.by)} asks` }, cards: cards.map((c) => ({ id: id(c), face: kit.face(c), ...(phase === 'antwort' && !hit ? { dim: true } : {}) })) });
    }
    if (fertig) zones.push({ id: 'quartett', kind: 'row', label: { de: 'Quartett!', en: 'Quartet!' }, cards: cardsOf(fertig.g).map((c) => show(c, { by: fertig.seat })) });
    if (stock.length) zones.push({ id: 'stapel', kind: 'stack', label: { de: 'Stapel', en: 'Stock' }, cards: hide(Math.min(3, stock.length), 'stapel'), count: stock.length });

    const seats = state.hands.map((h, i) => {
      const k = laid[i].length; const badges = []; const letters = laid[i].map((g) => LETTERS[g]).sort().join(' ');
      if (k) badges.push({ text: i !== seat && (n > 3 || k > 3) ? letters : { de: `${k === 1 ? 'Quartett' : 'Quartette'} ${letters}`, en: `${k === 1 ? 'Quartet' : 'Quartets'} ${letters}` }, tone: 'gold' });
      if (k && i !== seat && h.length && n > 2) badges.push({ text: cardsText(h.length), tone: 'muted' });      // offene Karten am Platz: Dann schreibt der Tisch die Zahl nicht mehr dazu
      if (i === seat && phase === 'zieht' && state.zieher === i && neu) badges.push({ text: `+${code(neu.cards[0])}`, tone: 'green' });
      if (phase === 'foul' && i === state.turn) badges.push({ text: { de: 'Zug vorbei', en: 'turn over' }, tone: 'red' });
      if (i !== seat && !h.length && phase !== 'end' && !stock.length && fertig?.seat !== i) badges.push({ text: { de: 'fertig', en: 'done' }, tone: 'muted' });
      return { cards: h.length, badges };
    });
    const open = openGroups(state).filter((g) => g !== fertig?.g).map((g) => LETTERS[g]).join(' ');
    const facts = [{ label: { de: 'Noch offen', en: 'Still open' }, value: open || { de: 'nichts mehr', en: 'none' } }, ...notes(state, seat)]; const left = state.grenze - state.fragen; if ((left <= NEAR || state.regeln.blind) && phase !== 'end') facts.push({ label: state.regeln.blind ? { de: 'Züge übrig', en: 'Turns left' } : { de: 'Fragen übrig', en: 'Questions left' }, value: String(left) });
    const idle = seat >= 0 && !state.hands[seat].length && !stock.length && phase !== 'end' && fertig?.seat !== seat;
    // Ab vier Spielern dauert es, bis man wieder dran ist. Solange nur andere fragen und antworten, darf man vorspulen.
    const busy = { frage: [state.turn], ziehen: [state.turn], gefragt: [frage?.by, frage?.to], geben: [frage?.by, frage?.to], antwort: [frage?.by, frage?.to], vergessen: [neu?.seat, neu?.von], quartett: [fertig?.seat], zieht: [state.zieher, ...(state.regeln.blind && neu ? [neu.von] : [])] }[phase]; const wait = n > 3 && seat >= 0 && !!busy && !busy.includes(seat);
    const why = {}; if (phase === 'geben' && frage.to === seat) for (const c of state.hands[seat]) if (groupOf(c) !== frage.g) why[c] = { de: `Gefragt ist eine Karte aus ${LETTERS[frage.g]}`, en: `The question was about ${LETTERS[frage.g]}` };
    if (mine && narrow(state, seat)) for (const c of state.hands[seat]) if (groupOf(c) !== state.wahl) why[c] = { de: 'Für eine andere Gruppe tipp erst die gewählte Karte wieder ab', en: 'To switch groups, tap the chosen card again first' };
    return { phase, prompt: promptSammeln(state, seat), ...(Object.keys(why).length ? { why } : {}), ...(mine && state.regeln.ansagen ? { plain: { de: 'Du bist dran', en: 'Your turn' } } : {}), tip: tipSammeln(state, seat), seats, zones, facts, counts: true, ...(idle ? { idle } : wait ? { idle: 'turn' } : {}) };
  }

  /** Zwischen den Stichen sieht jeder seine oberste Karte, mit Hausregel die obersten drei. */
  const seesTop = (state) => ['wahl', 'legen', 'foul'].includes(state.phase);
  function viewTrumpf(state, seat) {
    const { phase, turn, tisch, sieger, wert, haufen } = state; const several = (state.regeln.auswahl || 1) > 1; const at = state.gewaehlt || 0; const ks = [wert, state.wert2].filter((k) => k != null); const beiseite = !!state.regeln.beiseite;
    const tops = seesTop(state) && seat >= 0 ? state.hands[seat].slice(0, reach(state, seat)) : []; const laid = phase === 'legen' && seat >= 0 ? state.gelegt[seat] : null;
    const mine = tops[turn === seat && phase === 'wahl' ? at : laid ?? 0] || tisch.find((t) => t.seat === seat)?.card || null; const numbers = (card, list) => list.map((k) => value(card, k)).join(' / ');
    // Vom eigenen Stapel sieht man nur die obersten Karten. Beim Vergleich liegt eine in der Mitte, darunter ist alles verdeckt.
    const own = (c, k) => show(c, several && phase === 'legen' ? { mark: numbers(c, ks), tone: 'blue', ...(laid === k ? { up: true } : {}) } : {});
    const zones = state.hands.map((h, i) => handZone(state, i, i !== seat ? hide(Math.min(6, h.length), `h${i}-`) : tops.length ? tops.map(own) : phase === 'end' ? [] : hide(Math.min(several ? 3 : 1, h.length), 'mein'))).map((z) => (z.owner === seat && !several ? { ...z, big: true } : z));
    if (phase === 'legen' && turn !== seat) zones.push({ id: `liegt${turn}`, kind: 'row', label: `${s(turn)} ${numbers(calling(state), ks)}`, cards: [{ id: `${kit.face(calling(state))}.ruf`, face: kit.face(calling(state)) }] });
    for (const t of tisch) zones.push({ id: `liegt${t.seat}`, kind: 'row', label: `${s(t.seat)} ${numbers(t.card, ks)}`, cards: [show(t.card, { by: t.seat, ...(sieger.includes(t.seat) ? {} : { dim: true }) })] });
    if (haufen.length) zones.push({ id: 'haufen', kind: 'stack', label: state.blind && phase !== 'vergleich' ? { de: 'Extra für den ersten Stich', en: 'Extra for the first trick' } : { de: 'Haufen', en: 'Pile' }, cards: hide(Math.min(3, haufen.length), 'haufen'), count: haufen.length });
    const seats = state.hands.map((h, i) => {
      const k = h.length; const badges = []; const inside = tisch.some((t) => t.seat === i);
      if (!k && !inside && phase !== 'end') badges.push({ text: { de: 'raus', en: 'out' }, tone: 'muted' }); else if (i === seat) badges.push({ text: beiseite ? { de: `noch ${k}`, en: `${k} to go` } : cardsText(k), tone: 'muted' });
      if (beiseite) badges.push({ text: { de: `${state.beute[i].length} gewonnen`, en: `${state.beute[i].length} won` }, tone: 'green' });
      if (phase === 'legen' && i !== turn && state.gelegt[i] !== null) badges.push({ text: { de: 'hat gewählt', en: 'has chosen' }, tone: 'blue' });
      if (phase === 'foul' && i === state.turn) badges.push({ text: { de: 'Zug vorbei', en: 'turn over' }, tone: 'red' });
      if (sieger?.length === 1 && sieger[0] === i) badges.push({ text: { de: 'gewinnt', en: 'wins' }, tone: 'gold' }); else if (sieger?.includes(i)) badges.push({ text: state.uneins ? { de: 'einmal vorn', en: 'leads once' } : { de: 'gleich', en: 'tied' }, tone: 'blue' });
      return { cards: k, badges };
    });
    const now = state.stiche + (seesTop(state) ? 1 : 0); const max = state.regeln.schluss; const facts = [{ label: { de: 'Stich', en: 'Trick' }, value: max ? { de: `${Math.min(max, now)} von ${max}`, en: `${Math.min(max, now)} of ${max}` } : String(now) }];
    if (mine) VALUES.forEach((v, k) => facts.push({ label: v.name, value: String(value(mine, k)) }));
    const idle = seat >= 0 && !state.hands[seat].length && !tisch.some((t) => t.seat === seat) && phase !== 'end'; const l = state.letzter; const lk = l && [l.wert, l.wert2].filter((k) => k != null);
    return { phase, prompt: promptTrumpf(state, seat), ...(phase === 'wahl' && turn === seat && blocked(state).length ? { plain: promptTrumpf(state, seat, false) } : {}), tip: tipTrumpf(state, seat), seats, zones, facts, counts: true, ...(idle ? { idle } : {}), ...(l && l.winner !== null ? { lastTrick: { winner: l.winner, label: lk.length > 1 ? { de: lk.map((k) => VALUES[k].name.de).join(' und '), en: lk.map((k) => VALUES[k].name.en).join(' and ') } : VALUES[l.wert].name, cards: l.cards.map((t) => show(t.card, { by: t.seat, note: lk.length > 1 ? numbers(t.card, lk) : measure(value(t.card, l.wert), l.wert) })) } } : {}) };
  }

  /* ---------------------------------------------------------------- */
  /* Verdecktes neu verteilen                                          */
  /* ---------------------------------------------------------------- */
  /**
   * Ausgangspunkt ist die echte Verteilung, denn die passt sicher zu allem Bekannten. Dann werden sehr oft zwei
   * Karten getauscht, solange beide am neuen Ort liegen können und jeder behält, was er durch Fragen verraten hat.
   */
  function shuffleSammeln(state, seat, rng) {
    if (seat !== state.turn) { state.wahl = null; state.karte = null; } const { neu } = state; const secret = neu && neu.seat !== seat && (state.regeln.blind ? neu.von !== seat : neu.von === 'stapel' && !state.glueck); if (secret) state.neu = state.regeln.blind ? { ...neu, cards: [] } : null; const n = size(state); const m = denken(state, seat); state.wissen = state.wissen.map((w, v) => (v === seat ? w : state.wer.slice())); const spots = [];
    state.hands.forEach((h, i) => { if (i !== seat) h.forEach((c, k) => spots.push([h, k, i])); }); state.stock.forEach((c, k) => spots.push([state.stock, k, n]));
    const have = state.hands.map((h) => Array.from({ length: 8 }, (_, g) => count(h, g))); const own = fullHands(state);
    const fits = (i, out, into) => i === n || out === into || (have[i][out] - 1 >= state.min[i][out] && (own || have[i][into] < 3));
    for (let t = spots.length * 30; t > 0; t--) {
      const a = spots[Math.floor(rng() * spots.length)]; const b = spots[Math.floor(rng() * spots.length)]; const x = a[0][a[1]]; const y = b[0][b[1]]; if (a === b) continue;
      if (a[2] !== b[2]) {
        if (!(m[at(state, x)] & bit(b[2])) || !(m[at(state, y)] & bit(a[2]))) continue; const gx = groupOf(x); const gy = groupOf(y); if (!fits(a[2], gx, gy) || !fits(b[2], gy, gx)) continue;
        if (a[2] < n) { have[a[2]][gx]--; have[a[2]][gy]++; } if (b[2] < n) { have[b[2]][gy]--; have[b[2]][gx]++; }
      }
      a[0][a[1]] = y; b[0][b[1]] = x;
    }
  }
  /** Unbekannt sind die Karten, die seit dem Geben noch niemand gesehen hat. Die eigene oberste kennt man, und die, mit der gerade angesagt wurde. */
  function shuffleTrumpf(state, seat, rng) {
    if (state.turn !== seat && state.phase === 'wahl') { state.gewaehlt = 0; state.vor = null; }
    if (state.phase === 'legen') state.gelegt.forEach((k, i) => { if (k !== null && i !== seat && i !== state.turn) state.gelegt[i] = Math.floor(rng() * reach(state, i)); });
    const spots = []; state.hands.forEach((h, i) => { for (let k = i === seat && seesTop(state) ? reach(state, i) : state.phase === 'legen' && i === state.turn && state.gewaehlt === 0 ? 1 : 0; k < state.alt[i]; k++) if (!(state.phase === 'legen' && i === state.turn && k === state.gewaehlt)) spots.push([h, k]); }); for (let k = 0; k < state.blind; k++) spots.push([state.haufen, k]);
    kit.shuffle(spots.map(([l, k]) => l[k]), rng).forEach((c, j) => { const [l, k] = spots[j]; l[k] = c; });
  }

  /* ---------------------------------------------------------------- */
  const trumpf = (state) => state.art === 'trumpf';
  const valueButton = (state, seat, k) => ({ id: `wert:${k}`, label: valueText(state.hands[seat][state.gewaehlt || 0], k), tone: 'blue', order: k, pace: 1.6, ...(state.regeln.zwei ? { selected: state.vor === k } : {}), group: state.regeln.mief ? ((state.regeln.auswahl || 1) > 1 || state.regeln.beiseite ? { de: 'Hoch gewinnt, beim Mief tief', en: 'High wins, low for stink' } : { de: 'Der höchste gewinnt, beim Mief der kleinste', en: 'Highest wins, for stink the lowest' }) : { de: 'Der höchste Wert gewinnt', en: 'The highest value wins' } });
  /** Ohne Spielhilfe stehen alle offenen Gruppen als Knöpfe da, auch die falschen (tempting). Mit Spielhilfe reicht der Tipp auf eine Karte (plain). */
  const groupButton = (g) => ({ id: `gruppe:${g}`, label: LETTERS[g], tone: 'muted', order: g, group: { de: 'Nach einer Gruppe fragen', en: 'Ask for a group' } });
  /** Nach einem Foul ist der Nächste dran. */
  function afterFoul(state, ctx) {
    const next = (state.turn + 1) % size(state); if (!trumpf(state)) { pass(state, next, ctx); return; }
    const who = inStich(state); state.phase = 'wahl'; state.turn = who[(who.indexOf(state.turn) + 1) % who.length];
  }

  return {
    /* Für KI und Tests: Werte und sicheres Wissen. Beides kennt oder erschließt jeder am Tisch selbst. */
    denken, groupOf, memberOf, cardsOf, value, better, judge, beatenBy, openGroups, code, full, VALUES, MONSTER,

    /* 1. Mischen und geben. */
    setup(ctx) {
      const o = ctx.options; const n = ctx.players; const blind = o.art === 'ziehen'; const cards = kit.buildDeck(ctx.manifest.deck).filter((c) => o.karten !== 24 || groupOf(c) < 6);
      const state = {
        art: blind ? 'sammeln' : o.art, cards: sorted(cards), hands: Array.from({ length: n }, () => []), stock: [], haufen: [], phase: 'frage', turn: (ctx.dealer + 1) % n, neu: null, grund: null,
        regeln: { genau: blind || !['gruppe', 'eine'].includes(o.frage), weiter: !!o.weiter, danach: o.danach, ansagen: !!o.ansagen && !blind, stapel: !!o.stapel || n === 2, gleich: o.gleich, schluss: o.schluss, ansage: o.ansage, mief: !!o.mief, wechsel: !!o.wechsel,
          blind, eine: o.frage === 'eine', jede: !!o.jede, bluff: !!o.bluff && o.frage === 'karte', glueck: !!o.glueck, zauber: o.zauber || 'aus', ende: o.ende || 'alle', monster: !!o.monster, zwei: !!o.zwei, auswahl: o.auswahl || 1, beiseite: o.gewinn === 'beiseite' },
      };
      const mixed = kit.shuffle(cards, ctx.rng); ctx.emit({ type: 'deal' });
      (trumpf(state) ? setupTrumpf : setupSammeln)(state, mixed, ctx);
      return state;
    },

    turn: (state) => (['frage', 'ziehen', 'wahl'].includes(state.phase) ? state.turn : state.phase === 'geben' ? state.frage.to : state.phase === 'legen' ? picking(state) : null),

    /* 2. Fragen, Antworten und Vergleiche brauchen Zeit zum Lesen. */
    auto(state) {
      const wait = { start: ['ablegen', 1200], gefragt: ['antwort', 1200], zieht: ['gezogen', state.glueck ? 2200 : 1700], vergessen: ['zurueck', 2800], foul: ['foul', 2600], antwort: ['weiter', state.treffer?.length ? 1000 : state.frage?.grob ? 2200 : 1300], quartett: ['ablegen', 1900], vergleich: ['einsammeln', state.sieger?.length > 1 ? 3400 : 2900] }[state.phase];
      return wait ? { id: wait[0], delay: wait[1] } : null;
    },

    /* 3. Erst die Gruppe, dann die Karte, dann die Person. Zu zweit fällt die Person weg. */
    legal(state, seat) {
      if (state.phase === 'geben') return seat !== state.frage.to ? [] : sorted(state.hands[seat]).filter((c) => groupOf(c) === state.frage.g).map((card) => ({ id: `gib:${card}`, card }));
      if (state.phase === 'legen') return !picking(state).includes(seat) ? [] : state.hands[seat].slice(0, reach(state, seat)).map((card) => ({ id: `leg:${card}`, card, pace: 1.2 }));
      if (seat !== state.turn) return [];
      if (state.phase === 'wahl') return [...((state.regeln.auswahl || 1) > 1 ? state.hands[seat].slice(0, reach(state, seat)).map((card, k) => ({ id: `nimm:${card}`, card, selected: k === (state.gewaehlt || 0) })) : []), ...VALUES.map((_, k) => k).filter((k) => !blocked(state).includes(k)).map((k) => valueButton(state, seat, k))];
      if (state.phase === 'ziehen') return state.opfer === null ? askable(state, seat).map((i) => ({ id: `bei:${i}`, label: s(i), tone: 'blue', pace: 1.3 })) : state.hands[state.opfer].map((_, k) => ({ id: `zieh:${k}`, card: `?z${k}`, tap: 'one', title: { de: `Karte ${k + 1} von ${state.hands[state.opfer].length}`, en: `Card ${k + 1} of ${state.hands[state.opfer].length}` } }));
      if (state.phase !== 'frage') return [];
      const hand = sorted(state.hands[seat]); const done = complete(hand); const people = askable(state, seat); const { genau } = state.regeln; const { wahl, karte } = state; const out = [];
      if (state.danke) out.push({ id: 'danke', label: { de: 'Danke', en: 'Thank you' }, tone: 'green', pace: 0.6 });
      if (magic(state)) out.push({ id: 'bitte', label: { de: 'Bitte', en: 'Please' }, tone: 'green', selected: !!state.bitte });
      // Ohne Regel „nach jeder Gruppe fragen“ reichen die eigenen Karten zum Antippen, sonst stehen die übrigen Gruppen als Knöpfe da
      if (state.regeln.jede && people.length && !narrow(state, seat)) for (const g of openGroups(state)) if (!count(hand, g) && (wahl === null || g === wahl)) out.push({ ...groupButton(g), group: { de: 'Davon hast du noch nichts', en: 'You hold none of these' }, selected: g === wahl });
      for (const g of state.regeln.ansagen ? done : []) out.push({ id: `quartett:${g}`, label: done.length > 1 ? { de: `Quartett ${LETTERS[g]}!`, en: `Quartet ${LETTERS[g]}!` } : { de: 'Quartett!', en: 'Quartet!' }, tone: 'gold' });
      // Ist eine von mehreren Karten gewählt, geht es nur noch um die Person. Zurück führt die eigene Gruppe oder die gewählte Karte.
      if (people.length) for (const card of hand) if (!done.includes(groupOf(card)) && (!narrow(state, seat) || groupOf(card) === wahl)) out.push({ id: `wahl:${card}`, card, selected: groupOf(card) === wahl });
      if (wahl === null) { if (people.length) for (const g of openGroups(state)) if (count(hand, g) && !done.includes(g)) out.push({ ...groupButton(g), plain: true }); return out; }
      const lack = missing(state, seat, wahl);
      if (genau) for (const card of lack) if (people.length === 1) out.push({ id: `karte:${card}`, card, pace: 1.3 }); else if (lack.length > 1) out.push({ id: `karte:${card}`, card, selected: card === karte });
      if (genau && state.regeln.bluff && people.length && (karte === null || lack.length < 2 || hand.includes(karte))) for (const card of hand) if (groupOf(card) === wahl) out.push({ id: `karte:${card}`, label: { de: `${code(card)} (deine)`, en: `${code(card)} (yours)` }, tone: 'muted', pace: 1.3, group: { de: 'Bluffen: nach einer eigenen Karte fragen', en: 'Bluff: ask for a card of your own' }, ...(people.length > 1 ? { selected: card === karte } : {}) });
      if (karte || !genau) for (const i of people) out.push({ id: `frag:${i}`, label: s(i), tone: 'blue', pace: 1.3 });
      return out;
    },

    /* Falsche Versuche ohne Spielhilfe: eine Gruppe, die man nicht hat, ein Quartett, das keins ist, der gesperrte Wert. Jeder steht an dem Platz, an dem er auch erlaubt stünde. */
    tempting(state, seat) {
      if (seat !== state.turn) return []; const no = state.phase === 'wahl' ? blocked(state) : [];
      if (no.length) return no.map((k) => ({ ...valueButton(state, seat, k), why: { de: `${VALUES[k].name.de} war gerade dran und ist gesperrt`, en: `${VALUES[k].name.en} was used just now and is blocked` } }));
      if (state.phase !== 'frage' || state.wahl !== null) return []; const hand = state.hands[seat]; const out = [];
      if (state.regeln.ansagen && !complete(hand).length) out.push({ id: 'quartett', label: { de: 'Quartett!', en: 'Quartet!' }, tone: 'gold', why: { de: 'Du hast noch keine vier Karten einer Gruppe', en: 'You do not hold four cards of a group yet' } });
      for (const g of state.regeln.jede ? [] : openGroups(state)) if (!count(hand, g)) out.push({ ...groupButton(g), why: { de: `Du hast keine Karte aus ${LETTERS[g]}, danach darfst du nicht fragen`, en: `You hold no card of ${LETTERS[g]}, so you may not ask for it` } });
      return out;
    },
    /* Foul: Der Zug ist weg. Damit man es lesen kann, wartet der Tisch einen Moment. */
    foul(state, seat, ctx) {
      if (state.turn !== seat || !['frage', 'wahl'].includes(state.phase)) return; state.phase = 'foul'; ctx.emit({ type: 'sound', name: 'bust' });
    },

    /* 4. Eine Aktion ausführen. */
    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');
      if (verb === 'wahl') { const g = groupOf(arg); choose(state, seat, state.wahl === g && !narrow(state, seat) ? null : g); state.neu = null; } else if (verb === 'gruppe') { choose(state, seat, state.wahl === Number(arg) ? null : Number(arg)); state.neu = null; } else if (verb === 'karte') {
        const people = askable(state, seat); if (people.length === 1) ask(state, seat, state.wahl, arg, people[0], ctx); else state.karte = state.karte === arg ? null : arg;
      } else if (verb === 'frag') ask(state, seat, state.wahl, state.regeln.genau ? state.karte : null, Number(arg), ctx);
      else if (verb === 'quartett') layDown(state, seat, Number(arg), seat, ctx); else if (verb === 'antwort') answer(state, ctx);
      else if (verb === 'weiter') afterAnswer(state, ctx);
      else if (verb === 'gezogen') { const { zieher, folgt, gleiche } = state; state.neu = null; finishMove(state, zieher, folgt, gleiche, ctx); } else if (verb === 'foul') afterFoul(state, ctx);
      else if (verb === 'ablegen') store(state, ctx);
      else if (verb === 'bitte') state.bitte = !state.bitte;
      else if (verb === 'danke') { state.danke = null; ctx.emit({ type: 'say', seat, sound: 'truth', text: { de: 'Danke!', en: 'Thank you!' } }); }
      else if (verb === 'gib') hand(state, [arg], true, ctx);
      else if (verb === 'zurueck') { const { from, seat: who } = state.danke; state.danke = null; state.neu = null; pass(state, state.regeln.danach === 'gefragt' ? from : (who + 1) % size(state), ctx); }
      else if (verb === 'bei') state.opfer = Number(arg);
      else if (verb === 'zieh') drawBlind(state, seat, Number(arg), ctx);
      else if (verb === 'nimm') state.gewaehlt = state.hands[seat].indexOf(arg);
      else if (verb === 'leg') { state.gelegt[seat] = state.hands[seat].indexOf(arg); if (!picking(state).length) compare(state, ctx); }
      else if (verb === 'wert') { const k = Number(arg); if (!state.regeln.zwei) call(state, seat, k, null, ctx); else if (state.vor == null) state.vor = k; else if (state.vor === k) state.vor = null; else call(state, seat, state.vor, k, ctx); }
      else if (verb === 'einsammeln') collect(state, ctx);
    },

    /* 5. Abrechnung: ein Punkt je Quartett. Beim Trumpf-Quartett sind vier Karten so viel wert wie ein Quartett, dazu kommt einer für den Sieg. */
    result(state) {
      if (state.phase !== 'end') return null; const n = size(state); const cards = trumpf(state); const { grund } = state;
      const have = cards ? state.hands.map((_, i) => owned(state, i)) : state.laid.map((l) => l.length); const best = Math.max(...have); const winners = have.map((_, i) => i).filter((i) => have[i] === best);
      const points = cards ? have.map((k, i) => Math.ceil(k / 4) + (winners.includes(i) ? 1 : 0)) : have;
      const names = (list, lang) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${lang === 'de' ? 'und' : 'and'} ${list.at(-1)}`); const who = (lang) => names(winners.map(s), lang);
      const unit = cards ? { de: 'Karten', en: 'cards' } : { de: best === 1 ? 'Quartett' : 'Quartette', en: best === 1 ? 'quartet' : 'quartets' };
      const title = cards && best === state.cards.length ? { de: `Alle Karten: ${who('de')}`, en: `All the cards: ${who('en')}` } : winners.length > 1 ? { de: `Gleichstand mit ${best} ${cards || best === 1 ? unit.de : 'Quartetten'}: ${who('de')}`, en: `Tied on ${best} ${unit.en}: ${who('en')}` } : { de: `Die meisten ${cards ? 'Karten' : 'Quartette'}: ${who('de')}`, en: `Most ${cards ? 'cards' : 'quartets'}: ${who('en')}` };
      const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => have[b] - have[a] || a - b); const notes = [];
      if (cards) { notes.push({ de: 'Ein Punkt je vier Karten, aufgerundet, und einer extra für die meisten Karten.', en: 'One point per four cards, rounded up, and an extra one for the most cards.' }); if (grund === 'grenze') notes.push({ de: `Nach ${limit(state)} Stichen ist Schluss.`, en: `The round ends after ${limit(state)} tricks.` }); if (state.haufen.length) notes.push({ de: `${state.haufen.length} Karten vom letzten Gleichstand bekommt niemand.`, en: `Nobody gets the ${state.haufen.length} cards from the last tie.` }); } else { notes.push({ de: 'Jedes Quartett bringt einen Punkt.', en: 'Every quartet is worth one point.' }); if (grund === 'leer') notes.push({ de: 'Jemand hat keine Karten mehr. Was noch offen ist, zählt für niemanden.', en: 'Somebody has run out of cards. Groups that are still open count for nobody.' }); if (grund === 'bremse') notes.push({ de: `Nach ${state.grenze} ${state.regeln.blind ? 'Zügen' : 'Fragen'} ist Schluss. Offene Gruppen bekommt, wer die meisten Karten davon hat.`, en: `The round ends after ${state.grenze} ${state.regeln.blind ? 'turns' : 'questions'}. Open groups go to whoever holds most of their cards.` }); }
      const share = (k) => (cards ? k : 4 * k) / state.cards.length;   // besondere Erfolge (paket.json, feats)
      const feats = have.map((k, i) => [!cards && n > 2 && share(k) > 0.5 && 'haelfte', !cards && state.kenner?.includes(i) && 'serie', cards && n > 2 && share(k) >= 0.75 && 'herde', !cards && state.riecher >> i & 1 && 'riecher', cards && n > 2 && state.siegeszug >> i & 1 && 'siegeszug'].filter(Boolean));
      return {
        points, winners, title, notes, ...(feats.some((f) => f.length) ? { feats } : {}),
        lines: order.map((i) => ({ label: s(i), value: cards ? cardsText(have[i]) : have[i] ? { de: `${have[i]} (${state.laid[i].map((g) => LETTERS[g]).sort().join(' ')})`, en: `${have[i]} (${state.laid[i].map((g) => LETTERS[g]).sort().join(' ')})` } : '0' })),
      };
    },

    /* 6. Was sieht dieser Sitz? */
    view(state, seat) { return trumpf(state) ? viewTrumpf(state, seat) : viewSammeln(state, seat); },

    /* 7. Für die KI: alles neu verteilen, was seat nicht wissen kann. */
    determinize(state, seat, rng) { const x = clone(state); (trumpf(x) ? shuffleTrumpf : shuffleSammeln)(x, seat, rng); return x; },

    /* 8. Begründet den Tipp-Knopf in einem halben Satz. */
    explain(state, seat, actionId) {
      if (!trumpf(state)) return explainSammeln(state, seat, actionId);
      const [verb, arg] = actionId.split(':'); const ks = [state.wert, state.wert2].filter((k) => k != null);
      if (verb === 'nimm') return { de: 'die hat hier den besten Wert', en: 'that one has the best value here' };
      if (verb === 'leg') { const { best } = judge(state, [calling(state), arg], ks); return best.length === 1 && best[0] === arg ? { de: 'die ist besser als die angesagte', en: 'it is better than the one that was named' } : { de: 'dagegen kommst du kaum an, die ist am wenigsten wert', en: 'you can hardly beat that, and this one is worth least' }; }
      return rivals(beatenBy(state, state.hands[seat][state.gewaehlt || 0], Number(arg)));
    },
  };
};
