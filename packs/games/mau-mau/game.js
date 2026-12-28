/*
 * Mau-Mau – ausführlich kommentiert, als Vorlage für dein eigenes Spiel.
 *
 * So liest du die Datei: Der Zustand (state) ist ein einfaches Objekt. Jede
 * Funktion beantwortet genau eine Frage: Wer ist dran? Was ist erlaubt? Was
 * passiert dann? Was sieht wer? Ist die Runde vorbei?
 * Das vollständige Format steht in docs/PAKETFORMAT.md.
 *
 * Oben stehen die Hausregeln: was welche Karte kann (state.regeln sagt, was
 * gilt). Willst du dein eigenes Mau-Mau bauen, fang dort an. Unten, ab
 * „return“, stehen die sieben Funktionen, die der Tisch aufruft.
 *
 * Mit „Mau selbst rufen“ und „Reinwerfen“ läuft das Spiel in Echtzeit: Einer
 * ist dran, aber die anderen dürfen dazwischenrufen (aside und live, unten).
 */
export default (kit) => {
  const { suit, rank, face, show, hide, SUIT_NAMES } = kit;

  /* ---------------------------------------------------------------- */
  /* Die Regeln                                                        */
  /* ---------------------------------------------------------------- */
  /** So wird ohne Hausregeln gespielt. Jeder Name ist die id einer Option im paket.json. */
  const GRUND = {
    art: 'klassisch', mau: false, maustrafe: 2, mehrere: false, reinwerfen: false, legezwang: false, ziehen: '1', ziehschluss: false,
    siebenerkette: true, abwehr: 'nein', strafelegen: false, bube: 'nichtbube', ende: 'alles', achterkette: false, ass: 'normal', neunpasst: false,
    richtung: 'nie', zehn: 'normal', strafkoenig: 'keiner', koenigkarten: 4, joker: 'ohne', wertung: 'augen', bubedoppelt: false, mischendoppelt: false, tempo: 'normal',
  };
  /** Ältere Spielstände kennen noch kein state.regeln. */
  const rules = (state) => state.regeln || { ...GRUND, siebenerkette: state.chain };

  const RANKS = '23456789TJQKA';
  const isJoker = (card) => card[0] === 'X';
  /** Wert einer Karte, alle Joker gelten als gleich. */
  const kind = (card) => (isJoker(card) ? 'X' : rank(card));
  /** Was eine übrig gebliebene Karte dem Gewinner an Punkten einbringt. */
  const worth = (card) => (isJoker(card) ? 50 : rank(card) === 'J' ? 20 : kit.eyes(card) || Number(rank(card)));

  /** So viele Karten zieht der Nächste wegen dieser Karte. */
  function penalty(r, card) {
    if (rank(card) === '7' && !isJoker(card)) return 2;
    if (isJoker(card)) return r.joker === 'vier' ? 4 : 0;
    return rank(card) === 'K' && (r.strafkoenig === 'jeder' || r.strafkoenig === suit(card)) ? r.koenigkarten : 0;
  }
  const skips = (r, card) => (rank(card) === '8' && r.ass !== 'stattacht') || (rank(card) === 'A' && (r.ass === 'aussetzen' || r.ass === 'stattacht'));
  const turns = (r, card) => rank(card) === r.richtung;
  const wishes = (card) => isJoker(card) || rank(card) === 'J';
  const special = (r, card) => !!penalty(r, card) || skips(r, card) || turns(r, card) || wishes(card) || (rank(card) === 'A' && r.ass === 'nochmal') || (rank(card) === 'T' && r.zehn !== 'normal') || (rank(card) === '9' && r.neunpasst);

  /** Passt eine Karte auf den Ablagestapel? */
  function fits(state, card) {
    const r = rules(state); const top = state.pile.at(-1);
    if (state.draw > 0) return holds(state, r, card, top);                       // Eine Strafe ist offen: Nur bestimmte Karten helfen
    if (state.skip > 0) return skips(r, card) && kind(card) === kind(top);       // Aussetzen weitergeben
    if (isJoker(card) || (r.neunpasst && rank(card) === '9')) return true;
    if (rank(card) === 'J' && r.bube !== 'passend') return r.bube === 'immer' || rank(top) !== 'J';   // Bube auf alles, nur nicht auf Bube
    return suit(card) === state.suit || kind(card) === kind(top);
  }
  /** Reicht diese Karte eine offene Strafe weiter? */
  function holds(state, r, card, top) {
    if (!r.siebenerkette) return false;
    if (penalty(r, card)) return isJoker(card) || kind(card) === (state.kind || '7');
    if (rank(card) === 'J') return (r.abwehr === 'bube' || r.abwehr === 'beide') && (r.bube === 'nichtbube' ? kind(top) !== 'J' : r.bube === 'immer' || suit(card) === state.suit || kind(top) === 'J');
    return rank(card) === '8' && (r.abwehr === 'acht' || r.abwehr === 'beide') && (suit(card) === state.suit || kind(top) === '8');
  }
  /** Darf man mit diesen Karten fertig werden? */
  const mayEnd = (r, cards) => r.ende === 'alles' || !cards.some((c) => (r.ende === 'bube' ? wishes(c) : special(r, c)));

  /**
   * Alles, was seat ablegen könnte: [{ card, n, cards }]. card liegt am Ende oben. Gehen mehrere gleiche zusammen,
   * muss nur eine davon passen, und die liegt dann unten.
   */
  function plays(state, seat) {
    const r = rules(state); const hand = state.hands[seat]; const out = [];
    for (const card of hand) {
      const fit = fits(state, card);
      if (r.mehrere) {
        const same = hand.filter((c) => c !== card && kind(c) === kind(card)); const first = fit ? null : same.find((c) => fits(state, c));
        if (fit || first) for (let n = same.length + 1; n > 1; n--) {
          const cards = [...(first ? [first, ...same.filter((c) => c !== first)] : same).slice(0, n - 1), card];
          if (n < hand.length || mayEnd(r, cards)) out.push({ card, n, cards });
        }
      }
      if (fit && (hand.length > 1 || mayEnd(r, [card]))) out.push({ card, n: 1, cards: [card] });
    }
    return out;
  }
  const playId = ({ card, n }) => (n > 1 ? `play:${card}:${n}` : `play:${card}`);

  /** Was der Spieler am Zug tun kann, wenn er nichts ablegt: take, draw, pass, aussetzen oder null (er muss legen). */
  function other(state, list) {
    const must = rules(state).legezwang && list.length > 0;
    return must ? null : state.draw > 0 ? 'take' : state.skip > 0 ? 'aussetzen' : state.drawn ? 'pass' : 'draw';
  }

  /* ---------------------------------------------------------------- */
  /* Reihenfolge und Stapel                                            */
  /* ---------------------------------------------------------------- */
  const inGame = (state, seat) => state.hands[seat].length > 0;
  /** Der Sitz, der von from aus steps Plätze weiter ist. Wer schon fertig ist, zählt nicht mit. */
  function next(state, from, steps = 1) {
    const n = state.hands.length; const dir = state.dir || 1; let seat = from;
    for (let k = 0; k < steps; k++) { let guard = 0; do seat = (seat + dir + n) % n; while (!inGame(state, seat) && guard++ < n); }
    return seat;
  }

  /** Zieht eine Karte. Ist der Stapel leer, wird die Ablage gemischt. */
  function drawCard(state, ctx) {
    if (!state.stock.length) {
      const top = state.pile.pop();
      if (state.pile.length && rules(state).mischendoppelt && state.faktor < 8) { state.faktor *= 2; ctx.emit({ type: 'bonus', seat: state.turn, sound: 'deal', text: { de: `Neu gemischt: Runde zählt ×${state.faktor}`, en: `Reshuffled: round counts ×${state.faktor}` } }); }
      state.stock = kit.shuffle(state.pile, ctx.rng);
      state.pile = [top];
    }
    return state.stock.pop() || null;
  }
  function drawMany(state, seat, n, ctx) {
    for (let i = 0; i < n; i++) { const c = drawCard(state, ctx); if (c) state.hands[seat].push(c); }
    if (state.took) state.took[seat] += n;
  }

  /* ---------------------------------------------------------------- */
  /* Eine Karte ablegen und was sie bewirkt                            */
  /* ---------------------------------------------------------------- */
  const live = (state) => { const r = rules(state); return r.mau || r.reinwerfen; };

  function put(state, seat, cards, ctx) {
    const r = rules(state); const hand = state.hands[seat]; const top = cards.at(-1); const n = cards.length; const open = state.draw > 0; const before = state.suit;
    for (const c of cards) hand.splice(hand.indexOf(c), 1);
    remember(state, seat, cards);
    state.pile.push(...cards);
    state.suit = suit(top);
    state.drawn = false;
    if (live(state)) state.impuls = state.hands.map(() => Math.round(ctx.rng() * 1000) / 1000);
    if (hand.length === 1) { if (!r.mau) ctx.emit({ type: 'say', sound: 'last', seat, text: { de: 'Mau!', en: 'Mau!' } }); else if (!state.gesagt[seat]) state.offen = seat; }
    if (hand.length === 0) {
      ctx.emit({ type: 'say', sound: 'done', seat, text: { de: 'Mau-Mau!', en: 'Mau-Mau!' } });
      state.bubenschluss = rank(top) === 'J' && !isJoker(top);
      if (state.out) state.out.push(seat);
      const left = state.hands.filter((h) => h.length).length;
      if (r.art !== 'letzter' || left < 2) { state.phase = 'end'; state.winner = r.art === 'letzter' ? state.out[0] : seat; return; }
    }
    const punish = kit.sum(cards, (c) => penalty(r, c));
    if (punish) { state.draw += punish; state.kind = kind(top); state.strafer = seat; }                  // Sieben: Nächster zieht zwei
    if (turns(r, top) && n % 2) state.dir = -state.dir;
    let steps = 1;
    if (skips(r, top) && !open) { if (r.achterkette) state.skip = Math.max(0, state.skip - 1) + n; else steps = 1 + n; }   // Acht: Nächster setzt aus
    if (rank(top) === 'T' && r.zehn === 'alle') state.hands.forEach((h, s) => { if (s !== seat && h.length) { drawMany(state, s, n, ctx); ctx.emit({ type: 'bonus', seat: s, sound: 'draw', text: `+${n}` }); } });
    if (rank(top) === 'T' && r.zehn === 'wandern') wander(state, seat, ctx);
    tidy(state);
    if (wishes(top) && hand.length) { state.phase = 'wish'; return; }               // Bube: erst Farbe wünschen
    if (isJoker(top)) state.suit = before;                                         // Joker als letzte Karte: Die Farbe bleibt, wie sie war
    if (rank(top) === 'A' && r.ass === 'nochmal' && state.hands[seat].length) return;
    state.turn = next(state, seat, steps);
    skipOver(state, ctx);
  }
  /** Aussetzen weitergeben: Wer nichts Passendes hat, ist sofort übersprungen. */
  function skipOver(state, ctx) {
    while (state.skip > 0 && !plays(state, state.turn).length) {
      ctx.emit({ type: 'say', seat: state.turn, sound: 'pass', text: { de: 'Ich setze aus', en: 'I miss a turn' } });
      state.skip -= 1; state.turn = next(state, state.turn);
    }
  }
  /** Zehn als Wanderkarte: Alle geben ihr Blatt an den Nächsten. */
  function wander(state, seat, ctx) {
    const from = state.hands.map((_, s) => s).filter((s) => inGame(state, s)); const old = state.hands.slice(); const weak = state.mies.slice(); const to = new Map(from.map((s) => [s, next(state, s)]));
    for (const v of from) {                                                        // Wer wessen Karten kennt: das eigene Blatt und alles, was man früher weitergegeben hat
      const seen = {}; for (const c in state.kennt[v]) if (to.get(state.kennt[v][c]) !== v) seen[c] = to.get(state.kennt[v][c]);
      for (const c of old[v]) seen[c] = to.get(v); state.kennt[v] = seen;
    }
    for (const s of from) { state.hands[to.get(s)] = old[s]; state.mies[to.get(s)] = weak[s]; }
    state.offen = null; state.hands.forEach((h, s) => { state.gesagt[s] = h.length === 1; });
    ctx.emit({ type: 'say', seat, sound: 'swap', text: { de: 'Alle Blätter weiter!', en: 'Pass your hands!' } });
  }

  /** Nach jedem Zug: Wer keine einzelne Karte mehr hat, muss später neu „Mau“ rufen. */
  function tidy(state) {
    if (!state.gesagt) return;
    state.hands.forEach((h, s) => { if (h.length !== 1) state.gesagt[s] = false; });
    if (state.offen !== null && state.hands[state.offen].length !== 1) state.offen = null;
  }

  /**
   * Was jeder am Tisch mitbekommt: Wer zieht, hatte wohl nichts Passendes. mies[sitz] = { s, k, n }: Von seinen Karten
   * passen n weder zur Farbe s noch zum Wert k. Damit denkt die KI, siehe determinize.
   */
  function remember(state, seat, cards) {
    if (!state.mies) return;
    for (const c of cards) { const m = state.mies[seat]; if (m && !fitsNote(m, c)) m.n = Math.max(0, m.n - 1); for (const known of state.kennt) delete known[c]; }
  }
  const fitsNote = (m, card) => suit(card) === m.s || kind(card) === m.k || wishes(card);

  /* ---------------------------------------------------------------- */
  /* Dazwischen: Mau rufen, erwischen, reinwerfen                      */
  /* ---------------------------------------------------------------- */
  /** Karten, die seat auch außer der Reihe werfen darf: genau dieselbe, die oben liegt. */
  function throwIns(state, seat) {
    const r = rules(state); if (!r.reinwerfen || state.phase !== 'play') return [];
    const top = face(state.pile.at(-1)); const hand = state.hands[seat];
    return hand.filter((c) => face(c) === top && (seat !== state.turn || !fits(state, c)) && (hand.length > 1 || mayEnd(r, [c])));
  }
  /** „Mau“ geht nach der vorletzten Karte oder schon kurz davor. */
  function mayCall(state, seat) {
    if (!rules(state).mau || state.gesagt[seat]) return false;
    if (state.offen === seat) return true;
    const hand = state.hands[seat]; return state.phase === 'play' && seat === state.turn && hand.length > 1 && hand.length < 6 && plays(state, seat).some((p) => p.n === hand.length - 1);
  }
  const mayCatch = (state, seat) => rules(state).mau && state.offen !== null && state.offen !== seat;

  /** Bedenkzeiten der KI in Millisekunden und wie oft sie etwas nicht mitbekommt, je Stärke. */
  const TEMPO = { ruhig: 1.6, normal: 1, flott: 0.7 };
  const RUFT = [1500, 1000, 700, 600]; const MERKT = [3400, 2500, 1800, 1500]; const WIRFT = [2500, 1700, 1150, 950]; const ZIEHT = 1500; const WARTET = 2600;
  const VERGISST = [0.35, 0.12, 0.02, 0.01]; const SCHLAEFT = [0.55, 0.25, 0.06, 0.03]; const UEBERSIEHT = [0.5, 0.2, 0.04, 0.02];

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  const NUMBER = { de: ['', 'Eine', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht'], en: ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'] };
  const MANY = { 2: ['Zweien', 'twos'], 3: ['Dreien', 'threes'], 4: ['Vieren', 'fours'], 5: ['Fünfen', 'fives'], 6: ['Sechsen', 'sixes'], 7: ['Siebenen', 'sevens'], 8: ['Achten', 'eights'], 9: ['Neunen', 'nines'], T: ['Zehnen', 'tens'], J: ['Buben', 'jacks'], Q: ['Damen', 'queens'], K: ['Könige', 'kings'], A: ['Asse', 'aces'], X: ['Joker', 'jokers'] };
  /** Knopf zu einer Kartenauswahl: „Zwei Siebenen, Karo oben“ */
  function playLabel({ card, n }) {
    if (n === 1) return kit.cardName(card);
    const more = { de: `${NUMBER.de[n] || n} ${MANY[kind(card)][0]}`, en: `${NUMBER.en[n] || n} ${MANY[kind(card)][1]}` };
    return isJoker(card) ? more : { de: `${more.de}, ${SUIT_NAMES[suit(card)].de} oben`, en: `${more.en}, ${SUIT_NAMES[suit(card)].en.toLowerCase()} on top` };
  }
  const cardsText = (n) => ({ de: n === 1 ? '1 Karte' : `${n} Karten`, en: n === 1 ? '1 card' : `${n} cards` });

  function prompt(state, seat) {
    const r = rules(state); const mine = seat === state.turn;
    if (state.phase === 'end') return { de: 'Runde beendet', en: 'Round over' };
    if (seat >= 0 && !inGame(state, seat)) return { de: 'Du bist fertig. Die anderen spielen weiter', en: 'You are done. The others play on' };
    if (seat >= 0 && state.offen === seat) return { de: 'Nur noch eine Karte! Ruf schnell „Mau“', en: 'Just one card left! Quick, call “Mau”' };
    if (seat >= 0 && mayCatch(state, seat)) return { de: `{s${state.offen}} hat nicht „Mau“ gerufen!`, en: `{s${state.offen}} did not call “Mau”!` };
    if (seat >= 0 && throwIns(state, seat).length) return { de: 'Du hast genau dieselbe Karte. Wirf sie rein!', en: 'You hold the very same card. Throw it in!' };
    if (!mine) return { de: `{s${state.turn}} ist dran`, en: `{s${state.turn}} to play` };
    if (state.phase === 'wish') return state.vorab ? { de: 'Zu Beginn liegt ein Bube. Wünsch dir eine Farbe', en: 'The first card is a jack. Choose a suit' } : isJoker(state.pile.at(-1)) ? { de: 'Du hast einen Joker gelegt', en: 'You played a joker' } : { de: 'Du hast einen Buben gelegt', en: 'You played a jack' };
    const n = state.draw;
    if (n > 0 && (state.kind || '7') === '7' && r.abwehr === 'nein') return { de: `Eine Sieben! ${r.siebenerkette ? 'Leg eine Sieben oder zieh' : 'Zieh'} ${n} Karten`, en: `A seven! ${r.siebenerkette ? 'Play a seven or draw' : 'Draw'} ${n} cards` };
    if (n > 0) return plays(state, seat).length ? { de: `Gib die Strafe weiter oder zieh ${n} Karten`, en: `Pass the penalty on or draw ${n} cards` } : { de: `Strafe! Zieh ${n} Karten`, en: `Penalty! Draw ${n} cards` };
    if (state.skip > 0) { const k = kind(state.pile.at(-1)); return { de: `Leg ${k === 'A' ? 'ein Ass' : 'eine Acht'} oder setz aus`, en: `Play an ${k === 'A' ? 'ace' : 'eight'} or miss a turn` }; }
    if (state.drawn) return state.bezahlt ? { de: 'Strafe bezahlt. Du darfst noch legen', en: 'Penalty paid. You may still play' } : { de: 'Die gezogene Karte passt. Leg sie oder geh weiter', en: 'The card you drew fits. Play it or pass' };
    return { de: `Du bist dran: ${SUIT_NAMES[state.suit].de} oder gleicher Wert`, en: `Your turn: ${SUIT_NAMES[state.suit].en.toLowerCase()} or the same rank` };
  }

  /** Einsteigerhilfe: ein kurzer Satz zur Lage. Wer sie nicht braucht, schaltet sie in der App aus. */
  function tip(state, seat) {
    if (seat !== state.turn || state.phase === 'end') return null; const r = rules(state);
    if (state.phase === 'wish') return { de: 'Wünsch dir die Farbe, von der du die meisten Karten hast.', en: 'Ask for the suit you hold most cards of.' };
    if (r.art === 'rueckwaerts') return { de: 'Rückwärts: Wer zuerst keine Karten mehr hat, verliert. Gleiche Farben am Ende sind also schlecht.', en: 'Backwards: whoever runs out of cards first loses. So matching cards at the end are bad.' };
    if (state.draw > 0) return (state.kind || '7') === '7' && r.siebenerkette ? { de: 'Sieben heißt: Der Nächste zieht zwei Karten, wenn er nicht selbst eine Sieben legt.', en: 'A seven makes the next player draw two, unless they play a seven too.' } : null;
    if (state.skip > 0) return { de: 'Gibst du das Aussetzen weiter, trifft es den Nächsten.', en: 'If you pass it on, the next player is skipped instead.' };
    if (r.mau && state.hands[seat].length === 2) return { de: 'Gleich hast du nur noch eine Karte. Vergiss nicht, „Mau“ zu rufen.', en: 'You will soon be down to one card. Do not forget to call “Mau”.' };
    return abilities(r) || { de: 'Bube passt fast immer, Acht lässt den Nächsten aussetzen, Sieben lässt ihn zwei ziehen.', en: 'A jack nearly always fits, an eight skips the next player, a seven makes them draw two.' };
  }
  /** Haben andere Karten eine Wirkung als üblich, zählt die Einsteigerhilfe sie auf. */
  function abilities(r) {
    const name = (k) => ({ de: { 9: 'Neun', T: 'Zehn', Q: 'Dame', K: 'König', A: 'Ass' }[k], en: { 9: 'Nine', T: 'Ten', Q: 'Queen', K: 'King', A: 'Ace' }[k] }); const list = [];
    if (r.richtung !== 'nie') list.push({ de: `${name(r.richtung).de} dreht die Richtung`, en: `${name(r.richtung).en} turns the direction` });
    if (r.ass === 'nochmal') list.push({ de: 'Ass heißt noch einmal', en: 'Ace means go again' }); else if (r.ass !== 'normal') list.push({ de: `${r.ass === 'aussetzen' ? 'Acht und Ass' : 'Ass'}: Der Nächste setzt aus`, en: `${r.ass === 'aussetzen' ? 'Eight and ace' : 'Ace'}: next player is skipped` });
    if (r.zehn !== 'normal') list.push(r.zehn === 'alle' ? { de: 'Zehn: Alle anderen ziehen eine', en: 'Ten: everyone else draws one' } : { de: 'Zehn: Alle geben ihr Blatt weiter', en: 'Ten: all hands move on' });
    if (r.strafkoenig !== 'keiner') { const k = r.strafkoenig === 'jeder' ? { de: 'König', en: 'King' } : kit.cardName(`${r.strafkoenig}K.0`); list.push({ de: `${k.de}: ${r.koenigkarten} ziehen`, en: `${k.en}: draw ${r.koenigkarten}` }); }
    if (r.neunpasst) list.push({ de: 'Neun passt immer', en: 'Nine always fits' });
    return list.length ? { de: `${list.slice(0, 4).map((x) => x.de).join('. ')}.`, en: `${list.slice(0, 4).map((x) => x.en).join('. ')}.` } : null;
  }

  /** Warum eine Handkarte gerade nicht geht. */
  function why(state, seat) {
    const r = rules(state); const out = {}; if (seat !== state.turn || state.phase !== 'play') return null;
    for (const c of state.hands[seat]) {
      if (rank(c) === 'J' && !isJoker(c) && state.draw === 0 && !fits(state, c)) { if (r.bube === 'nichtbube' && kind(state.pile.at(-1)) === 'J') out[c] = { de: 'Bube auf Bube ist nicht erlaubt', en: 'A jack may not go on a jack' }; } else if (state.hands[seat].length === 1 && fits(state, c) && !mayEnd(r, [c])) out[c] = r.ende === 'bube' ? { de: 'Mit einem Buben darfst du nicht enden', en: 'You may not finish with a jack' } : { de: 'Mit einer besonderen Karte darfst du nicht enden', en: 'You may not finish with a special card' };
    }
    return Object.keys(out).length ? out : null;
  }

  return {
    /* Für ai.js: Die KI rechnet mit denselben Regeln. */
    rules, penalty, skips, wishes, kind, worth, next, VERGISST, SCHLAEFT,
    /** Alle Züge des Spielers, der dran ist, nur als ids. */
    moves(state) {
      if (state.phase === 'wish') return ['wish:C', 'wish:S', 'wish:H', 'wish:D'];
      const list = plays(state, state.turn); const rest = other(state, list); const out = list.map(playId); if (rest) out.push(rest); return out;
    },
    /** Schnelle Kopie zum Vorausrechnen. */
    copy: (s) => ({ ...s, hands: s.hands.map((h) => h.slice()), stock: s.stock.slice(), pile: s.pile.slice(), took: s.took && s.took.slice(), out: s.out && s.out.slice(), gesagt: s.gesagt && s.gesagt.slice(), mies: s.mies && s.mies.map((m) => m && { ...m }), kennt: s.kennt && s.kennt.map((k) => ({ ...k })) }),

    /* 1. Karten geben. ctx.rng ist der Zufall – nie Math.random benutzen. */
    setup(ctx) {
      const r = {}; for (const id in GRUND) r[id] = ctx.options[id] ?? GRUND[id];
      if (r.art === 'rueckwaerts') r.legezwang = true;                              // sonst zögen alle nur noch
      const { handkarten, karten = 'auto', erstekarte } = ctx.options; const full = karten === '52' || karten === '104'; const size = full ? 52 : 32;
      let copies = karten === '64' || karten === '104' || r.reinwerfen || (karten === 'auto' && ctx.players > 5) ? 2 : 1;
      while (size * copies <= ctx.players * handkarten + 1) copies += 1;
      const deck = kit.shuffle(kit.buildDeck({ ...ctx.manifest.deck, ranks: full ? [...RANKS] : ctx.manifest.deck.ranks, copies, jokers: r.joker === 'ohne' ? 0 : 2 }), ctx.rng);
      const hands = Array.from({ length: ctx.players }, () => deck.splice(0, handkarten));
      while (isJoker(deck.at(-1))) deck.unshift(deck.pop());                         // Ein Joker als erste Karte hätte keine Farbe
      const first = deck.pop();
      ctx.emit({ type: 'deal' });
      const state = {
        phase: 'play', hands, stock: deck, pile: [first], suit: suit(first),
        turn: (ctx.dealer + 1) % ctx.players,
        dir: 1,                                   // 1 im Uhrzeigersinn, -1 andersherum
        draw: 0, kind: null,                      // wie viele Karten gerade zu ziehen sind und welche Karte das ausgelöst hat
        skip: 0,                                  // wie viele noch aussetzen (nur mit „Aussetzen weitergeben“)
        drawn: false, bezahlt: false,             // hat der Spieler in diesem Zug schon gezogen, und war es eine Strafe?
        chain: r.siebenerkette, regeln: r, winner: null, steps: 0,
        took: hands.map(() => 0),                 // wie viele Karten jeder gezogen hat
        out: [], faktor: 1, bubenschluss: false, vorab: false,
        gesagt: hands.map(() => false), offen: null, impuls: hands.map(() => 1),   // wer „Mau“ gerufen hat, wer es gerade vergisst, wie aufmerksam die KI ist
        mies: hands.map(() => null), kennt: hands.map(() => ({})),
      };
      if (erstekarte) {                                                             // Die aufgedeckte Karte wirkt, als hätte der Geber sie gelegt
        if (penalty(r, first)) { state.draw = penalty(r, first); state.kind = kind(first); }
        if (turns(r, first)) { state.dir = -1; state.turn = next(state, ctx.dealer); }
        if (skips(r, first)) { if (r.achterkette) { state.skip = 1; skipOver(state, ctx); } else state.turn = next(state, state.turn); }
        if (wishes(first)) { state.phase = 'wish'; state.vorab = true; }
      }
      return state;
    },

    /* 2. Wer ist dran? */
    turn: (state) => (state.phase === 'end' ? null : state.turn),

    /* 3. Was darf dieser Sitz? Alles, was hier nicht steht, ist verboten. */
    legal(state, seat) {
      if (state.phase === 'end' || !inGame(state, seat)) return [];
      const r = rules(state); const actions = [];
      if (seat === state.turn && state.phase === 'wish') {
        const group = { de: 'Welche Farbe wünschst du dir?', en: 'Which suit do you want?' };
        for (const s of ['C', 'S', 'H', 'D']) actions.push({ id: `wish:${s}`, label: SUIT_NAMES[s], icon: s, group });
      } else if (seat === state.turn) {
        const list = plays(state, seat);
        for (const p of list) actions.push(r.mehrere ? { id: playId(p), card: p.card, ...(p.n > 1 ? { cards: p.cards } : {}), label: playLabel(p), hidden: true, tone: actions.some((a) => a.card === p.card) ? 'blue' : 'gold' } : { id: playId(p), card: p.card });
        const rest = other(state, list);
        if (rest === 'take') actions.push({ id: 'take', card: '?stock0', label: { de: `${state.draw} Karten ziehen`, en: `Draw ${state.draw} cards` }, tone: 'red' });
        if (rest === 'aussetzen') actions.push({ id: 'aussetzen', label: { de: 'Aussetzen', en: 'Miss a turn' }, tone: 'muted' });
        if (rest === 'draw') actions.push({ id: 'draw', card: '?stock0', label: r.ziehen === '1' ? { de: 'Karte ziehen', en: 'Draw a card' } : r.ziehen === 'passt' ? { de: 'Ziehen, bis es passt', en: 'Draw until one fits' } : { de: `Bis zu ${r.ziehen === '2' ? 'zwei' : 'drei'} ziehen`, en: `Draw up to ${r.ziehen === '2' ? 'two' : 'three'}` }, tone: 'blue' });
        if (rest === 'pass') actions.push({ id: 'pass', label: { de: 'Weiter', en: 'Pass' }, tone: 'muted' });
      }
      // Dazwischen, auch außer der Reihe
      for (const card of throwIns(state, seat)) actions.push({ id: `rein:${card}`, card });
      if (mayCall(state, seat)) actions.push({ id: 'mau', label: { de: 'Mau!', en: 'Mau!' }, tone: state.offen === seat ? 'gold' : 'green', key: 'm', ...(state.offen === seat ? { big: true } : {}) });
      if (mayCatch(state, seat)) actions.push({ id: 'erwischt', label: { de: 'Mau vergessen!', en: 'Forgot Mau!' }, tone: 'red', key: 'v' });
      return actions;
    },

    /** Mit „Wer kann, muss legen“ ist Ziehen manchmal der falsche Knopf. Nur für Spieler ohne Spielhilfe. */
    tempting(state, seat) {
      if (state.phase !== 'play' || seat !== state.turn || !rules(state).legezwang || state.draw > 0 || state.skip > 0) return [];
      const list = plays(state, seat); if (other(state, list)) return [];
      const reason = { de: 'Wer legen kann, muss legen', en: 'If you can play, you must' };
      return [state.drawn ? { id: 'pass', label: { de: 'Weiter', en: 'Pass' }, tone: 'muted', why: reason } : { id: 'draw', label: { de: 'Karte ziehen', en: 'Draw a card' }, tone: 'blue', why: reason }];
    },

    /* 4. Eine Aktion ausführen. state wird direkt geändert. */
    apply(state, seat, actionId, ctx) {
      const [verb, arg, count] = actionId.split(':');
      const hand = state.hands[seat]; const r = rules(state);

      if (verb === 'mau') {
        state.gesagt[seat] = true; if (state.offen === seat) state.offen = null;
        ctx.emit({ type: 'say', sound: 'last', seat, text: { de: 'Mau!', en: 'Mau!' } });
        return;
      }
      if (verb === 'erwischt') {
        const late = state.offen; state.offen = null; drawMany(state, late, r.maustrafe, ctx);
        ctx.emit({ type: 'say', sound: 'double', seat, text: { de: 'Mau vergessen!', en: 'You forgot Mau!' } });
        ctx.emit({ type: 'bonus', seat: late, sound: 'draw', text: `+${r.maustrafe}` });
        return;
      }

      state.steps += 1;
      if (verb !== 'wish') state.offen = null;                                      // Der nächste Zug ist da: Jetzt ist es zu spät zum Erwischen
      if (verb === 'play' || verb === 'rein') {
        const cards = count ? plays(state, seat).find((p) => p.card === arg && p.n === +count).cards : [arg];
        if (verb === 'rein') { state.turn = seat; ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: 'Reingeworfen!', en: 'Thrown in!' } }); }   // Von hier geht es weiter
        state.bezahlt = false; put(state, seat, cards, ctx);
        return brake(state);
      }
      if (verb === 'wish') {
        state.suit = arg;
        state.phase = 'play';
        ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: `Ich wünsche mir ${SUIT_NAMES[arg].de}`, en: `I want ${SUIT_NAMES[arg].en.toLowerCase()}` } });
        if (state.vorab) { state.vorab = false; return; }                           // Der Wunsch zu Beginn: Danach legt derselbe Spieler
      } else if (verb === 'take') {
        drawMany(state, seat, state.draw, ctx); if (state.draw > 5 && state.strafer != null) state.ladung = (state.ladung || 0) | 1 << state.strafer;   // Bits statt Liste: So stimmt es auch in den Kopien, mit denen die KI rechnet
        state.draw = 0; state.kind = null; tidy(state);
        if (r.strafelegen && plays(state, seat).length) { state.drawn = true; state.bezahlt = true; return; }
      } else if (verb === 'draw') {
        if (state.mies) state.mies[seat] = { s: state.suit, k: kind(state.pile.at(-1)), n: hand.length };
        let hit = false; const most = r.ziehen === 'passt' ? 200 : Number(r.ziehen);
        for (let i = 0; i < most && !hit; i++) {
          const c = drawCard(state, ctx); if (state.took) state.took[seat] += 1;
          if (!c) break;
          hand.push(c); hit = fits(state, c);
        }
        tidy(state);
        if (hit && !r.ziehschluss) { state.drawn = true; return; }                   // passt sie, darf man sie noch legen
      } else if (verb === 'aussetzen') {
        state.skip -= 1; ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Ich setze aus', en: 'I miss a turn' } });
      }
      state.drawn = false; state.bezahlt = false;
      state.turn = next(state, seat);
      skipOver(state, ctx);
      return brake(state);
    },

    /** Spielhilfe „Foul“: Eine falsche Karte kostet eine Strafkarte. */
    foul(state, seat, ctx) { const c = drawCard(state, ctx); if (c) { state.hands[seat].push(c); tidy(state); ctx.emit({ type: 'bonus', seat, sound: 'draw', text: { de: 'Strafkarte!', en: 'Penalty card!' } }); } },

    /* 5. Ist die Runde vorbei? Der Gewinner bekommt, was die anderen noch auf der Hand haben. */
    result(state) {
      if (state.phase !== 'end') return null;
      const r = rules(state); if (r.art === 'letzter') return byPlace(state); if (r.art === 'rueckwaerts') return backwards(state);
      const lines = []; const factor = (state.faktor || 1) * (r.bubedoppelt && state.bubenschluss && !state.hands[state.winner].length ? 2 : 1); const own = r.wertung === 'strafe';
      let total = 0; const values = state.hands.map(() => 0);
      state.hands.forEach((h, i) => {
        if (i === state.winner || !h.length) return;
        const value = kit.sum(h, worth);
        total += value; values[i] = value;
        lines.push({ label: { de: `{s${i}}: ${cardsText(h.length).de}`, en: `{s${i}}: ${cardsText(h.length).en}` }, value: r.wertung === 'sieg' ? String(h.length) : `${own ? '−' : '+'}${value}` });
      });
      if (r.wertung === 'sieg') total = 1;
      if (state.faktor > 1) lines.push({ label: { de: 'Stapel neu gemischt', en: 'Pile reshuffled' }, value: `× ${state.faktor}` });
      if (factor > (state.faktor || 1)) lines.push({ label: { de: 'Mit Bube beendet', en: 'Finished with a jack' }, value: '× 2' });
      // Besondere Erfolge: Name und Text stehen im paket.json unter „feats“, hier je Sitz die geschafften IDs.
      const feats = state.hands.map((h, i) => {
        const big = state.ladung >> i & 1 && 'ladung'; if (i !== state.winner || h.length) return big ? [big] : []; const top = state.pile.at(-1);
        return [state.took?.[i] === 0 && 'ohne', state.hands.some((x) => x.length >= 10) && 'berg', rank(top) === 'J' && !isJoker(top) && 'bube', state.hands.length > 2 && state.hands.every((x, k) => k === i || x.length > 3) && 'weit', big].filter(Boolean);
      });
      return {
        ...(feats.some((f) => f.length) ? { feats } : {}),
        points: state.hands.map((_, i) => (own ? 0 - values[i] * factor : i === state.winner ? total * factor : 0)),
        winners: [state.winner],
        title: { de: `{s${state.winner}}: alle Karten los`, en: `{s${state.winner}}: all cards gone` },
        lines,
        ...(own ? { notes: [{ de: 'Jeder schreibt sich die eigenen Karten als Minuspunkte auf.', en: 'Everyone writes down their own cards as minus points.' }] } : { total: String(total * factor), totalSeat: state.winner }),
      };
    },

    /* 6. Was sieht dieser Sitz? Fremde Karten nur mit hide() – nie die echten IDs verraten. */
    view(state, seat) {
      const r = rules(state); const mine = seat === state.turn; const n = state.hands.length; const out = state.out || [];
      const order = (c) => (isJoker(c) ? 99 : 'CSHD'.indexOf(suit(c)) * 20 + RANKS.indexOf(rank(c)));
      const badges = (h, i) => {
        if (!h.length && r.art === 'letzter') return [{ text: { de: `${out.indexOf(i) + 1}. Platz`, en: `Place ${out.indexOf(i) + 1}` }, tone: out[0] === i ? 'gold' : 'green' }];
        if (i === seat) return [];
        if (h.length === 1 && (!r.mau || state.gesagt[i])) return [{ text: { de: 'Mau', en: 'Mau' }, tone: 'red' }];
        return [{ text: n > 5 ? String(h.length) : cardsText(h.length), tone: 'muted' }];
      };
      const facts = [{ label: { de: 'Farbe', en: 'Suit' }, value: SUIT_NAMES[state.suit], icon: state.suit }];
      if (r.richtung !== 'nie' && n > 2) facts.push({ label: { de: 'Richtung', en: 'Direction' }, value: state.dir > 0 ? { de: 'links herum', en: 'to the left' } : { de: 'rechts herum', en: 'to the right' } });
      if (state.draw > 0 && (r.abwehr !== 'nein' || r.strafkoenig !== 'keiner' || r.joker === 'vier')) facts.push({ label: { de: 'Strafe', en: 'Penalty' }, value: cardsText(state.draw) });
      if (state.skip > 0) facts.push({ label: { de: 'Aussetzen', en: 'Skip' }, value: String(state.skip) });
      if (state.faktor > 1) facts.push({ label: { de: 'Runde zählt', en: 'Round counts' }, value: `× ${state.faktor}` });
      const reasons = seat >= 0 && inGame(state, seat) ? why(state, seat) : null;
      return {
        phase: state.phase,
        prompt: prompt(state, seat), ...(mine && state.drawn ? { plain: { de: 'Du hast gezogen. Leg eine Karte oder geh weiter', en: 'You have drawn. Play a card or pass' } } : null),
        tip: tip(state, seat), ...(reasons ? { why: reasons } : null),
        ...(seat >= 0 && state.phase !== 'end' && !inGame(state, seat) ? { idle: true } : null),
        ...(seat >= 0 && live(state) ? { merk: { impuls: state.impuls[seat] } } : null),   // für die KI: ob dieser Sitz gerade aufpasst
        seats: state.hands.map((h, i) => ({ cards: h.length, badges: badges(h, i) })),
        zones: [
          ...state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.slice().sort((a, b) => order(a) - order(b)).map((c) => show(c)) : hide(h.length, `h${i}-`) })),
          { id: 'stock', kind: 'stack', label: { de: 'Ziehstapel', en: 'Draw pile' }, cards: state.stock.length ? hide(1, 'stock') : [], count: state.stock.length },
          { id: 'pile', kind: 'stack', label: { de: 'Ablage', en: 'Discard pile' }, cards: state.pile.slice(-3).map((c) => show(c)) },
        ],
        facts,
      };
    },

    /* 7. Für die KI: Alles, was seat nicht kennt, neu verteilen. Wer vorhin ziehen musste, bekommt eher Karten, die damals nicht passten. */
    determinize(state, seat, rng) {
      const s = kit.clone(state); const known = s.kennt?.[seat] || {};
      const keep = s.hands.map((h, i) => (i === seat ? h : h.filter((c) => known[c] === i))); const unknown = s.stock.concat(...s.hands.map((h, i) => (i === seat ? [] : h.filter((c) => known[c] !== i))));
      const cards = kit.shuffle(unknown, rng);
      s.hands = s.hands.map((h, i) => {
        if (i === seat) return h; const hand = keep[i]; const m = s.mies?.[i]; let bad = m ? m.n - hand.length : 0;
        while (hand.length < h.length) { let at = cards.length - 1; if (bad-- > 0 && rng() < 0.9) while (at > 0 && fitsNote(m, cards[at])) at -= 1; hand.push(cards.splice(at, 1)[0]); }
        return hand;
      });
      s.stock = cards;
      if (s.impuls) s.impuls = s.impuls.map((x, i) => (i === seat ? x : 1)); if (s.kennt) s.kennt = s.kennt.map((k, i) => (i === seat ? k : {}));
      return s;
    },

    /* 8. Echtzeit, aber nur mit den Hausregeln „Mau selbst rufen“ und „Reinwerfen“. aside nennt die Sitze, die gerade dazwischengehen könnten. */
    aside: (state) => (state.phase === 'end' || !live(state) ? [] : state.hands.map((_, s) => s).filter((s) => s !== state.turn && inGame(state, s) && (state.offen !== null || throwIns(state, s).length))),
    live(state, seat, level) {
      if (state.phase === 'end' || !live(state)) return null;
      const f = TEMPO[rules(state).tempo] || 1; const l = level - 1; const awake = state.impuls[seat]; const open = state.offen !== null;
      if (state.offen === seat && awake >= VERGISST[l]) return { key: `mau${state.steps}`, wait: RUFT[l] * f };
      if (open && state.offen !== seat && awake >= SCHLAEFT[l]) return { key: `vergessen${state.steps}`, wait: MERKT[l] * f };
      if (seat !== state.turn && rules(state).art !== 'rueckwaerts' && awake >= UEBERSIEHT[l] && throwIns(state, seat).length) return { key: `rein${state.steps}`, wait: WIRFT[l] * f };
      if (seat === state.turn) return { key: `zug${state.steps}${open}`, wait: (open ? WARTET : ZIEHT) * (state.phase === 'wish' ? 0.6 : 1) * f };
      return { key: 'nichts', wait: null };
    },

    /* 9. Begründet den Tipp-Knopf in einem halben Satz. */
    explain(state, seat, id) {
      const [verb, card, count] = id.split(':'); const r = rules(state); const hand = state.hands[seat]; const near = state.hands[next(state, seat)].length <= 2;
      if (verb === 'mau') return { de: 'sonst kann dich jemand erwischen', en: 'or someone may catch you' };
      if (verb === 'erwischt') return { de: `das kostet {s${state.offen}} ${cardsText(r.maustrafe).de}`, en: `that costs {s${state.offen}} ${cardsText(r.maustrafe).en}` };
      if (verb === 'rein') return { de: 'so wirst du außer der Reihe eine Karte los', en: 'that sheds a card out of turn' };
      if (verb === 'wish') { const n = hand.filter((c) => suit(c) === card).length; return n ? { de: `davon hast du ${n === 1 ? 'selbst eine Karte' : `${n} Karten`}`, en: `you hold ${n === 1 ? 'one' : n} of these` } : { de: 'die fehlt den anderen vermutlich', en: 'the others probably lack it' }; }
      if (verb === 'take') return { de: 'dagegen hilft dir gerade nichts', en: 'nothing you hold helps against it' };
      if (verb === 'draw') return plays(state, seat).length ? { de: 'deine passende Karte ist später mehr wert', en: 'the card that fits is worth more later' } : { de: 'du hast nichts, was passt', en: 'nothing you hold fits' };
      if (verb === 'pass' || verb === 'aussetzen') return { de: 'heb dir die Karte lieber auf', en: 'better save that card' };
      if (r.art === 'rueckwaerts') return { de: 'was du behältst, passt später am seltensten', en: 'what you keep will rarely fit later' };
      if ((+count || 1) === hand.length) return { de: 'damit hast du gewonnen', en: 'that wins the round' };
      if (state.draw > 0) return { de: 'so muss der Nächste ziehen und nicht du', en: 'that way the next player draws, not you' };
      if (+count > 1) return { de: `so wirst du ${count} Karten auf einmal los`, en: `that gets rid of ${count} cards at once` };
      if (penalty(r, card)) return near ? { de: 'der Nächste ist fast fertig und muss jetzt ziehen', en: 'the next player is nearly done and now has to draw' } : { de: 'der Nächste muss ziehen', en: 'the next player has to draw' };
      if (skips(r, card)) return near ? { de: 'der Nächste ist fast fertig und setzt jetzt aus', en: 'the next player is nearly done and now misses a turn' } : { de: 'der Nächste setzt aus', en: 'the next player misses a turn' };
      if (wishes(card)) return { de: 'du bestimmst, welche Farbe gilt', en: 'you decide which suit counts' };
      const later = hand.filter((c) => c !== card && (suit(c) === suit(card) || rank(c) === rank(card))).length;
      return later ? { de: 'danach passt noch mehr aus deiner Hand', en: 'more of your hand fits after it' } : worth(card) > 9 ? { de: 'die zählt am Ende viel, also weg damit', en: 'it counts a lot at the end, so get rid of it' } : { de: 'die anderen Karten brauchst du noch', en: 'you will still need the other cards' };
    },
  };

  /** Notbremse, falls sich alle im Kreis drehen: Dann gewinnt die kleinste Hand. */
  function brake(state) {
    const n = state.hands.length; if (state.phase === 'end' || state.steps <= (n > 5 || (state.regeln && rules(state).art !== 'klassisch') ? 60 * n + 160 : 400)) return;
    state.phase = 'end'; state.winner = state.hands.reduce((best, h, i) => (h.length < state.hands[best].length ? i : best), 0);
  }
  /** Bis zum Letzten gespielt: Punkte nach Platz. */
  function byPlace(state) {
    const n = state.hands.length; const rest = state.hands.map((_, s) => s).filter((s) => !state.out.includes(s)).sort((a, b) => state.hands[a].length - state.hands[b].length || a - b); const order = [...state.out, ...rest];
    const points = Array(n).fill(0); order.forEach((s, i) => { points[s] = n - 1 - i; });
    return {
      points, winners: [order[0]], aside: order.slice(1, -1), title: { de: `Letzter Platz: {s${order.at(-1)}}`, en: `Last place: {s${order.at(-1)}}` },
      lines: order.map((s, i) => ({ label: { de: `${i + 1}. {s${s}}`, en: `${i + 1}. {s${s}}` }, value: state.hands[s].length ? cardsText(state.hands[s].length) : { de: 'fertig', en: 'done' } })),
      heads: points.map((p) => (p === n - 1 ? { de: 'Du bist Erster', en: 'You come first' } : p ? { de: `Du bist auf Platz ${n - p}`, en: `You finish in place ${n - p}` } : { de: 'Du bist Letzter', en: 'You come last' })),
    };
  }
  /** Rückwärts gespielt: Wer zuerst fertig ist, verliert. Viele Karten sind gut. */
  function backwards(state) {
    const size = state.hands.map((h) => h.length); const points = size.map((x) => size.filter((y) => y < x).length); const all = size.map((_, s) => s); const lost = state.winner;
    return {
      points, winners: all.filter((s) => s !== lost), title: { de: `Zu früh fertig: {s${lost}}`, en: `Out of cards too soon: {s${lost}}` },
      lines: all.slice().sort((a, b) => size[b] - size[a] || a - b).map((s) => ({ label: `{s${s}}`, value: cardsText(size[s]) })),
      notes: [{ de: 'Einen Punkt gibt es für jeden, der weniger Karten hat.', en: 'You get one point for everyone with fewer cards.' }],
      heads: all.map((s) => (s === lost ? { de: 'Zu früh fertig', en: 'Done too soon' } : { de: 'Nicht verloren', en: 'You did not lose' })),
    };
  }
};
