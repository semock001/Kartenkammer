/*
 * Jass: Schieber, dazu Coiffeur, Differenzler und Sidi Barrani mit demselben Kern.
 *
 * Ablauf: ansage | steigern | schaetzen → [kontra] → play → [zeigen] → play → end
 *   ansage    die Vorhand wählt oder schiebt, danach muss der Partner wählen
 *   steigern  Sidi Barrani: reihum höhere Punktzahlen bieten, drei „Weiter“ beenden es
 *   schaetzen Differenzler: Jeder sagt an, wie viele Punkte er holt
 *   zeigen    nach dem ersten Stich liegen die gültigen Weise kurz offen
 *
 * Spiele (game.type): 'C' 'S' 'H' 'D' Trumpffarben, 'oben', 'unten', 'slalomo', 'slalomu', 'gusti', 'mary'.
 * weis[sitz]: null = noch nicht gefragt, [] = nichts gewiesen, sonst die gewiesenen Folgen und Vierlinge.
 * shown: Karten, die der ganze Tisch bei einem Sitz gesehen hat (Weise, aufgedeckter Trumpf, Schellen-Sieben).
 */
export default (kit) => {
  const { show, hide, sum, SUIT_NAMES, SUITS } = kit;
  const SEATS = [0, 1, 2, 3];
  const ORDER = '6789TJQKA';                                                   // Rangfolge ohne Trumpf und beim Weisen
  const pos = (card) => ORDER.indexOf(card[1]);
  const TRUMP_POWER = { 6: 0, 7: 1, 8: 2, T: 3, Q: 4, K: 5, A: 6, 9: 7, J: 8 };
  const PLAIN_EYES = { A: 11, K: 4, Q: 3, J: 2, T: 10 };
  const TRUMP_EYES = { ...PLAIN_EYES, J: 20, 9: 14 };
  const LADDER = ['C', 'S', 'D', 'H', 'oben', 'unten', 'slalom', 'gusti', 'mary'];   // Felder im Coiffeur, zugleich die Faktoren 1 bis 9
  const FIELDS = { kurz: 6, mittel: 7, lang: 9 };
  const BIDS = [...Array.from({ length: 12 }, (_, i) => 40 + 10 * i), 157, 257];
  const LAST = 5;
  const lower = (t) => t.toLowerCase();
  const upper = (t) => t[0].toUpperCase() + t.slice(1);
  const team = (seat) => seat % 2;
  const inPairs = (state) => state.art !== 'differenzler';

  /* ---------------------------------------------------------------- Spiele */
  const NAMES = {
    oben: { de: 'Obenabe', en: 'Obenabe' }, unten: { de: 'Undenufe', en: 'Undenufe' }, slalom: { de: 'Slalom', en: 'Slalom' }, gusti: { de: 'Gusti', en: 'Gusti' }, mary: { de: 'Mary', en: 'Mary' },
    slalomo: { de: 'Slalom, erst oben', en: 'Slalom, tops first' }, slalomu: { de: 'Slalom, erst unten', en: 'Slalom, bottoms first' },
  };
  const nameOf = (type) => SUIT_NAMES[type] || NAMES[type];
  const trumpOf = (game) => (game && SUITS.includes(game.type) ? game.type : null);
  const field = (type) => (type.startsWith('slalom') ? 'slalom' : type);        // Slalom: erst hoch oder erst tief, sonst ein und dasselbe Spiel
  const mixed = (type) => type.startsWith('slalom') || type === 'gusti' || type === 'mary';
  /** Gewinnt im n-ten Stich (ab 0) die niedrigste Karte? */
  function isDown({ type, turn }, n) {
    return type === 'unten' || (type === 'slalomo' && n % 2 === 1) || (type === 'slalomu' && n % 2 === 0) || (type === 'gusti' && n >= turn) || (type === 'mary' && n < turn);
  }
  const startsDown = (game) => isDown(game, 0);

  /** Welche Spiele gibt es an diesem Tisch? */
  function contracts({ opt }) {
    const list = SUITS.slice();
    if (opt.obenunten) list.push('oben', 'unten');
    if (opt.slalom) list.push('slalomo', 'slalomu');
    if (opt.gusti) list.push('gusti');
    if (opt.mary) list.push('mary');
    return list;
  }
  /** Was seat jetzt wählen darf. Im Coiffeur nur Felder, die sein Team noch nicht gespielt hat. */
  const choices = (state, seat) => (state.sheet ? contracts(state).filter((t) => !(field(t) in state.sheet[team(seat)])) : contracts(state));
  function factorOf({ opt, art }, type) {
    if (art === 'coiffeur') return LADDER.indexOf(field(type)) + 1;
    if (art !== 'schieber' || opt.faktoren === 'einfach') return 1;
    if (opt.faktoren === 'treppe') return LADDER.indexOf(field(type)) + 1;
    if (mixed(type)) return opt.slalomfaktor;
    if (type === 'oben' || type === 'unten') return 3;
    return (opt.doppelt === 'schwarz' ? 'CS' : 'SD').includes(type) ? 2 : 1;
  }
  const doubled = (state) => 2 ** state.kontra.length;
  const factor = (state) => (state.game ? state.game.factor : 1) * doubled(state);

  /* ---------------------------------------------------------------- Karten */
  function eyes(card, game, opt) {
    const r = card[1];
    const t = trumpOf(game);
    if (t === card[0]) return TRUMP_EYES[r] || 0;
    if (!game || t) return PLAIN_EYES[r] || 0;
    if (r === '8') return 8;
    if (opt.undenwert === 'sechs' && startsDown(game)) { if (r === '6') return 11; if (r === 'A') return 0; }
    return PLAIN_EYES[r] || 0;
  }
  function power(state, card, lead) {
    if (card[0] === trumpOf(state.game)) return 20 + TRUMP_POWER[card[1]];
    if (card[0] !== lead[0]) return -1;
    return isDown(state.game, state.winners.length) ? 8 - pos(card) : pos(card);
  }
  const winnerOf = (state, trick) => trick[kit.trickWinner(trick.map((x) => x.card), (card, lead) => power(state, card, lead))].seat;
  const isBuur = (state, card) => card[1] === 'J' && card[0] === trumpOf(state.game);

  /** Karten, die seat jetzt legen darf. */
  function playable(state, seat) {
    const hand = state.hands[seat];
    if (!state.trick.length) return hand;
    const lead = state.trick[0].card;
    const t = trumpOf(state.game);
    const same = hand.filter((c) => c[0] === lead[0]);
    if (!t) return same.length ? same : hand;
    if (lead[0] === t) return same.some((c) => !isBuur(state, c)) ? same : hand;   // den Buur muss niemand zugeben
    const top = Math.max(-1, ...state.trick.filter((x) => x.card[0] === t).map((x) => TRUMP_POWER[x.card[1]]));
    const trumps = hand.filter((c) => c[0] === t && (state.opt.untertrumpf === 'frei' || TRUMP_POWER[c[1]] > top));
    if (same.length) return hand.filter((c) => same.includes(c) || trumps.includes(c));
    const rest = hand.filter((c) => c[0] !== t);
    if (!rest.length && (state.opt.untertrumpf === 'nurtrumpf' || !trumps.length)) return hand;
    return hand.filter((c) => rest.includes(c) || trumps.includes(c));
  }

  /** Trumpf zuerst, dann die Farben abwechselnd schwarz und rot, jeweils die stärkste Karte vorn. */
  function sortHand(hand, game) {
    const t = trumpOf(game);
    const down = game && !t && startsDown(game);
    const by = (s) => hand.filter((c) => c[0] === s).sort((a, b) => (s === t ? TRUMP_POWER[b[1]] - TRUMP_POWER[a[1]] : down ? pos(a) - pos(b) : pos(b) - pos(a)));
    const black = ['C', 'S'].filter((s) => s !== t).map(by).filter((l) => l.length);
    const red = ['H', 'D'].filter((s) => s !== t).map(by).filter((l) => l.length);
    const [first, second] = red.length > black.length ? [red, black] : [black, red];
    const out = t ? by(t) : [];
    for (let i = 0; i < 2; i++) { if (first[i]) out.push(...first[i]); if (second[i]) out.push(...second[i]); }
    return out;
  }

  /* ---------------------------------------------------------------- Weisen */
  const runPoints = (n, opt) => (n === 3 ? 20 : n === 4 ? 50 : opt.langefolge === 'hundert' ? 100 : (n - 3) * 50);
  const quadPoints = (r, opt) => (r === 'J' ? 200 : r === '9' ? 150 : 'TQKA'.includes(r) || opt.vierkleine ? 100 : 0);
  function runsOf(cards, opt) {
    const out = [];
    for (const s of SUITS) {
      const own = cards.filter((c) => c[0] === s).sort((a, b) => pos(a) - pos(b));
      for (let i = 0, j; i < own.length; i = j) {
        for (j = i + 1; j < own.length && pos(own[j]) === pos(own[j - 1]) + 1;) j++;
        if (j - i >= 3) out.push({ kind: 'folge', n: j - i, points: runPoints(j - i, opt), cards: own.slice(i, j) });
      }
    }
    return out;
  }
  /** Alle Weise einer Hand, der höchste zuerst. Ohne die Hausregel „doppelweis“ zählt jede Karte nur einmal, dann gilt die wertvollste Aufteilung. */
  function melds(hand, opt) {
    const quads = [...ORDER].filter((r) => quadPoints(r, opt) && hand.filter((c) => c[1] === r).length === 4)
      .map((r) => ({ kind: 'vier', n: 4, points: quadPoints(r, opt), cards: SUITS.map((s) => `${s}${r}.0`) }));
    let best = [];
    let most = -1;
    for (let m = 0; m < 2 ** quads.length; m++) {
      const used = quads.filter((_, i) => m >> i & 1);
      const list = [...used, ...runsOf(opt.doppelweis ? hand : hand.filter((c) => !used.some((q) => q.cards.includes(c))), opt)];
      const all = sum(list, (x) => x.points);
      if (all > most) { most = all; best = list; }
    }
    return best.sort((a, b) => b.points - a.points || b.n - a.n);
  }
  /** Vergleicht zwei Weise: Punkte, Länge, Höhe, Trumpf. Größer als 0: a ist besser. */
  function compare(a, b, game, opt) {
    const t = trumpOf(game);
    const turned = !t && startsDown(game) && opt.weisunten;
    const high = (x) => (turned ? 8 - pos(x.cards[0]) : pos(x.cards.at(-1)));
    const isT = (x) => (x.kind === 'folge' && x.cards[0][0] === t ? 1 : 0);
    return a.points - b.points || a.n - b.n || high(a) - high(b) || isT(a) - isT(b);
  }
  const seatOrder = (state) => SEATS.map((i) => (state.first + i * state.step) % 4);
  /** Der beste Weis am Tisch, bei völligem Gleichstand der, der zuerst an der Reihe war. */
  function bestWeis(state) {
    let best = null;
    for (const seat of seatOrder(state)) for (const x of state.weis[seat] || []) if (!best || compare(x, best.meld, state.game, state.opt) > 0) best = { seat, meld: x };
    return best;
  }
  const RUN_NAMES = [null, null, null, ['Dreiblatt', 'run of three'], ['Vierblatt', 'run of four'], ['Fünfblatt', 'run of five'], ['Sechsblatt', 'run of six'], ['Siebenblatt', 'run of seven'], ['Achtblatt', 'run of eight'], ['Neunblatt', 'run of nine']];
  const meldName = (x) => (x.kind === 'folge' ? { de: RUN_NAMES[x.n][0], en: RUN_NAMES[x.n][1] } : { de: 'Vier Gleiche', en: 'four of a kind' });
  /** Muss seat vor seiner ersten Karte sagen, ob er weist? */
  const asksWeis = (state, seat) => state.phase === 'play' && state.opt.weisen !== 'ohne' && !state.winners.length && state.trick.length < 4 && state.turn === seat && state.weis[seat] === null && melds(state.hands[seat], state.opt).length > 0;

  /* ---------------------------------------------------------------- Punkte */
  /** Punkte dieser Runde für ein Team, ohne Faktor, nach Herkunft. */
  function ledger(state, t) {
    const { opt } = state;
    const own = SEATS.filter((s) => team(s) === t);
    const tricks = sum(own, (s) => state.tricks[s]);
    const weis = state.weisen && (!opt.weisstich || tricks) ? state.weisen[t] : 0;
    const match = tricks === 9 ? (opt.kontermatch && team(state.game.seat) !== t ? 200 : opt.match) : 0;
    return { tricks, stich: sum(own, (s) => state.pts[s]), match, weis, stoeck: state.stoeck !== null && team(state.stoeck) === t ? 20 : 0 };
  }
  /** Punkte dieser Runde für ein Team, mit Faktor. */
  function worth(state, t) {
    if (!state.game) return 0;
    const l = ledger(state, t);
    const f = factor(state);
    return (l.stich + l.match) * f + (l.weis + l.stoeck) * (state.opt.weiseinfach ? doubled(state) : f);
  }
  /** Schieber: Wer das Ziel erreicht, bedankt sich, und die Partie ist sofort vorbei. order: wer zuerst zählen darf. */
  function thank(state, ctx, order) {
    if (state.phase === 'end' || !state.goal || state.opt.bedanken !== 'sofort') return;
    const t = order.find((x) => state.base[x] + worth(state, x) >= state.goal);
    if (t !== undefined) finishThanks(state, ctx, t);
  }
  function finishThanks(state, ctx, t, by) {
    state.dank = t;
    state.phase = 'end';
    const seat = by ?? (state.pts[t + 2] > state.pts[t] ? t + 2 : t);
    ctx.emit({ type: 'say', sound: 'done', seat, text: { de: 'Bedankt!', en: 'Thank you!' } });
  }

  /* ---------------------------------------------------------------- Ablauf */
  function begin(state, type, seat) {
    state.game = { type, seat, factor: factorOf(state, type), turn: state.opt.wechsel };
    if (state.opt.ausspiel === 'partner' && state.pushed) state.first = seat;
    state.turn = state.first;
    state.phase = state.opt.kontra ? 'kontra' : 'play';
  }
  /** Wer darf jetzt verdoppeln? Erst die Gegner des Ansagers, nach einem Kontra seine eigene Seite. */
  const mayDouble = (state) => SEATS.filter((s) => (team(s) === team(state.game.seat)) === (state.kontra.length === 1) && !state.nein.includes(s));

  /** Farben, die ein Sitz nachweislich nicht mehr hat. Der Buur kann trotz fehlender Trümpfe noch da sein. */
  function voids(state) {
    const out = SEATS.map(() => ({}));
    const t = trumpOf(state.game);
    let lead = null;
    let top = -1;
    state.log.forEach((x, i) => {
      const s = x.card[0];
      if (i % 4 === 0) { lead = s; top = -1; }
      if (s !== lead && (s !== t || lead === t)) out[x.seat][lead] = true;
      if (s !== t) return;
      const p = TRUMP_POWER[x.card[1]];
      // Wer untertrumpft, hatte nur noch Trümpfe.
      if (lead !== t && p < top && state.opt.untertrumpf !== 'frei') for (const q of SUITS) if (q !== t) out[x.seat][q] = true;
      top = Math.max(top, p);
    });
    return out;
  }

  /** Grobe Schätzung, wie viele Punkte ein Blatt allein holt (Differenzler). */
  function expect(hand, game) {
    const t = trumpOf(game);
    if (!t) {
      const down = startsDown(game);
      let v = 6;
      for (const s of SUITS) {
        const own = hand.filter((c) => c[0] === s).map((c) => (down ? 8 - pos(c) : pos(c)));
        for (let k = 8; own.includes(k); k--) v += 17;
        if (!own.includes(8) && own.includes(7)) v += own.includes(6) ? 12 : 5;
      }
      return Math.min(150, v);
    }
    const W = { J: 32, 9: 21, A: 15, K: 11, Q: 10, T: 12, 8: 6, 7: 5, 6: 5 };
    let v = sum(hand.filter((c) => c[0] === t), (c) => W[c[1]]) - 2;
    for (const s of SUITS) if (s !== t) v += hand.includes(`${s}A.0`) ? 12 : hand.includes(`${s}K.0`) ? 3 : 0;
    return Math.max(0, Math.min(157, v));
  }

  /** Slalom ist erst ein Knopf, danach fragt der Tisch, was im ersten Stich gewinnt. */
  const kinds = (list) => list.filter((t) => t !== 'slalomu').map(field);
  const ways = (verb) => [
    { id: `${verb}:slalomo`, label: { de: 'Erst gewinnt hoch', en: 'High wins first' }, tone: 'gold' }, { id: `${verb}:slalomu`, label: { de: 'Erst gewinnt tief', en: 'Low wins first' }, tone: 'gold' },
    { id: 'zurueck', label: { de: 'Zurück', en: 'Back' }, tone: 'muted' },
  ];

  /* ---------------------------------------------------------------- Texte */
  const suitWord = (s) => ({ de: SUIT_NAMES[s].de, en: lower(SUIT_NAMES[s].en) });
  const pairName = (t) => ({ de: `{s${t}} und {s${t + 2}}`, en: `{s${t}} and {s${t + 2}}` });

  /** Einsteigerhilfe: ein Satz zur Lage. */
  function tip(state, seat) {
    const { phase, game, trick, art } = state;
    const hand = state.hands[seat];
    if (state.pick === 'slalom') return { de: 'Danach wechselt es mit jedem Stich: mal gewinnt die höchste, mal die niedrigste Karte.', en: 'After that it alternates with every trick: now the highest card wins, now the lowest.' };
    if (phase === 'ansage') {
      if (state.pushed) return { de: 'Dein Partner hatte nichts Starkes. Du musst wählen, zurückschieben geht nicht.', en: 'Your partner had nothing strong. You have to choose, you cannot push back.' };
      if (art === 'coiffeur') return { de: 'Jedes Feld spielt dein Team nur einmal. Heb dir hohe Faktoren für gute Blätter auf.', en: 'Your team plays each box only once. Save the high factors for good hands.' };
      const good = SUITS.some((s) => { const own = hand.filter((c) => c[0] === s); return own.some((c) => c[1] === 'J') && (own.length >= 4 || (own.length === 3 && own.some((c) => c[1] === '9'))); });
      return good ? { de: 'Der Trumpf-Bube heißt Buur und zählt 20, die Trumpf-Neun heißt Nell und zählt 14. Eine lange Farbe mit Buur ist ein guter Trumpf.', en: 'The trump jack is called Buur and counts 20, the trump nine is called Nell and counts 14. A long suit with its Buur makes good trumps.' }
        : { de: 'Ohne lange Farbe mit Bube oder Neun darfst du schieben. Dann wählt dein Partner.', en: 'Without a long suit headed by the jack or nine you may push. Then your partner chooses.' };
    }
    if (phase === 'steigern') return state.bid ? { de: 'Dein Gebot gilt für dich und deinen Partner. Bist du schwach, sag weiter.', en: 'Your bid counts for you and your partner together. If your hand is weak, pass.' } : { de: 'Biete so viele Punkte, wie ihr zu zweit holen könnt. Schafft ihr sie, zählt das Gebot noch einmal dazu.', en: 'Bid as many points as you two can win. If you make it, the bid is added on top.' };
    if (phase === 'schaetzen') return { de: 'Im Spiel sind 157 Punkte, im Schnitt 39 für jeden. Trumpf-Bube, Trumpf-Neun und Asse holen Stiche.', en: 'There are 157 points in play, 39 each on average. The trump jack, trump nine and aces win tricks.' };
    if (phase === 'kontra') return { de: 'Das verdoppelt die Runde für beide Seiten. Es lohnt sich nur mit starken Karten.', en: 'This doubles the round for both sides. It is only worth it with strong cards.' };
    if (phase !== 'play') return null;
    if (asksWeis(state, seat)) return state.opt.weisen === 'alle' ? { de: 'Weisen heißt: Reihen und vier Gleiche melden. Das bringt Punkte, noch bevor der erste Stich fertig ist.', en: 'Weisen means declaring runs and four of a kind. It scores before the first trick is even over.' } : { de: 'Weisen heißt: Reihen und vier Gleiche melden. Punkte bekommt nur das Team mit dem höchsten Weis.', en: 'Weisen means declaring runs and four of a kind. Only the team with the highest one scores.' };
    const t = trumpOf(game);
    const down = isDown(game, state.winners.length);
    if (art === 'differenzler') {
      const left = state.guess[seat] - state.pts[seat];
      if (left > 0) return { de: `Dir fehlen noch ${left} Punkte bis zu deiner Ansage.`, en: `You still need ${left} points to reach your prediction.` };
      return left === 0 ? { de: 'Du hast genau, was du angesagt hast. Jetzt am besten keinen Stich mehr.', en: 'You have exactly what you predicted. Now try not to win another trick.' } : { de: `Du hast ${-left} Punkte zu viel. Jeder weitere Stich kostet.`, en: `You are ${-left} points over. Every further trick costs you.` };
    }
    if (!trick.length) {
      if (!t) return down ? { de: 'Tief gewinnt: Die Sechs ist jetzt die höchste Karte ihrer Farbe.', en: 'Low wins: the six is now the highest card of its suit.' } : { de: 'Ohne Trumpf gewinnt die höchste Karte der angespielten Farbe. Spiel deine sicheren Karten zuerst.', en: 'Without trumps the highest card of the suit led wins. Lead your sure winners first.' };
      const own = hand.filter((c) => c[0] === t).length;
      const out = sum(SEATS, (s) => state.hands[s].filter((c) => c[0] === t).length) - own;   // das kann sich jeder ausrechnen
      return own && out && team(seat) === team(game.seat) ? { de: 'Ihr habt den Trumpf gewählt: Zieh den Gegnern ihre Trümpfe ab, dann sind eure hohen Karten sicher.', en: 'Your side chose trumps: draw the opponents’ trumps, then your high cards are safe.' } : { de: 'Ein Ass gewinnt seine Farbe, solange niemand mit Trumpf sticht.', en: 'An ace wins its suit as long as nobody plays a trump.' };
    }
    const lead = trick[0].card[0];
    if (lead === t) return hand.some((c) => isBuur(state, c)) ? { de: 'Den Buur (Trumpf-Bube) musst du nie zugeben, auch wenn Trumpf gespielt wird.', en: 'You never have to give up the Buur (trump jack), even when trumps are led.' } : { de: 'Trumpf von oben: Bube, Neun, Ass, König, Dame, Zehn, 8, 7, 6.', en: 'Trumps from the top: jack, nine, ace, king, queen, ten, 8, 7, 6.' };
    if (winnerOf(state, trick) === (seat + 2) % 4) return { de: 'Dein Partner liegt vorn. Gib ihm Punkte dazu, das heißt schmieren.', en: 'Your partner is winning. Add points to the trick.' };
    if (t && hand.some((c) => c[0] === t)) return { de: 'Du darfst immer mit Trumpf stechen, auch wenn du die Farbe hättest.', en: 'You may always play a trump, even if you could follow suit.' };
    return down ? { de: 'Bedienen heißt: dieselbe Farbe legen. In diesem Stich gewinnt die niedrigste Karte.', en: 'You must follow suit. In this trick the lowest card wins.' } : { de: 'Bedienen heißt: dieselbe Farbe legen. Die höchste Karte der Farbe gewinnt.', en: 'You must follow suit. The highest card of that suit wins.' };
  }

  function prompt(state, seat, active) {
    const { phase, game, trick } = state;
    const me = seat >= 0 && (Array.isArray(active) ? active.includes(seat) : active === seat);
    if (phase === 'end') return state.dank !== null ? { de: 'Bedankt! Die Partie ist entschieden', en: 'Thank you! The game is decided' } : { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'neu') return { de: 'Alle sagen weiter. Es wird neu gegeben', en: 'Everyone passed. The cards are dealt again' };
    if (me && state.pick === 'slalom') return { de: 'Slalom: Was gewinnt im ersten Stich?', en: 'Slalom: what wins the first trick?' };
    if (phase === 'ansage') {
      if (!me) return state.pushed ? { de: `Geschoben: {s${active}} muss den Trumpf wählen`, en: `Pushed: {s${active}} has to choose trumps` } : { de: `{s${active}} wählt den Trumpf oder schiebt`, en: `{s${active}} chooses trumps or pushes` };
      return state.pushed ? { de: `{s${state.first}} hat geschoben. Wähl den Trumpf`, en: `{s${state.first}} pushed. Choose trumps` } : { de: 'Wähl den Trumpf oder schieb', en: 'Choose trumps or push' };
    }
    if (phase === 'steigern') {
      if (!me) return { de: `{s${active}} überlegt ein Gebot`, en: `{s${active}} thinks about a bid` };
      if (state.pick) return { de: `Wie viele Punkte holt ihr mit ${nameOf(state.pick).de}?`, en: `How many points will you two win with ${nameOf(state.pick).en}?` };
      return state.bid ? { de: `{s${state.bid.seat}} bietet ${state.bid.points}. Höher bieten?`, en: `{s${state.bid.seat}} bids ${state.bid.points}. Go higher?` } : { de: 'Womit willst du bieten?', en: 'What do you want to bid with?' };
    }
    if (phase === 'schaetzen') {
      if (me) return { de: 'Wie viele Punkte wirst du holen?', en: 'How many points will you win?' };
      return state.opt.offen ? { de: `{s${active}} sagt an`, en: `{s${active}} predicts` } : { de: 'Die anderen schätzen noch', en: 'The others are still predicting' };
    }
    if (phase === 'kontra') {
      if (!me) return { de: 'Will jemand verdoppeln?', en: 'Does anyone want to double?' };
      return state.kontra.length ? { de: `Kontra von {s${state.kontra[0]}}! Gehst du mit Rekontra dagegen?`, en: `Kontra from {s${state.kontra[0]}}! Do you answer with rekontra?` } : { de: `{s${game.seat}} spielt ${nameOf(game.type).de}. Willst du verdoppeln?`, en: `{s${game.seat}} plays ${nameOf(game.type).en}. Do you want to double?` };
    }
    if (phase === 'zeigen') {
      if (state.weisen[0] && state.weisen[1]) return { de: 'Diese Weise zählen', en: 'These melds score' };
      const t = state.weisen[0] ? 0 : 1;
      const n = state.weisen[t];
      if (seat < 0) return { de: `Der höchste Weis bringt ${n} Punkte`, en: `The highest meld scores ${n} points` };
      return team(seat) === t ? { de: `Euer Weis ist der höchste und bringt ${n} Punkte`, en: `Your meld is the highest and scores ${n} points` } : { de: `Die Gegner haben den höchsten Weis: ${n} Punkte`, en: `Your opponents have the highest meld: ${n} points` };
    }
    if (trick.length === 4) {
      const w = winnerOf(state, trick);
      const n = sum(trick, (x) => eyes(x.card, game, state.opt));
      if (state.opt.bedanken === 'selbst') return w === seat ? { de: 'Dein Stich', en: 'Your trick' } : { de: `Stich für {s${w}}`, en: `{s${w}} takes the trick` };
      return w === seat ? { de: `Dein Stich: ${n} Punkte`, en: `Your trick: ${n} points` } : { de: `Stich für {s${w}}: ${n} Punkte`, en: `{s${w}} takes the trick: ${n} points` };
    }
    if (!me) return { de: `{s${active}} ist dran`, en: `{s${active}} to play` };
    if (asksWeis(state, seat)) return { de: 'Du hast einen Weis. Willst du ihn melden?', en: 'You hold a meld. Do you want to declare it?' };
    const add = !mixed(game.type) ? { de: '', en: '' } : isDown(game, state.winners.length) ? { de: '. Tief gewinnt', en: '. Low wins' } : { de: '. Hoch gewinnt', en: '. High wins' };
    if (!trick.length) return { de: `Du spielst aus${add.de}`, en: `You lead${add.en}` };
    const lead = trick[0].card[0];
    const w = suitWord(lead);
    const t = trumpOf(game);
    const hand = state.hands[seat];
    const own = hand.filter((c) => c[0] === lead);
    if (lead === t) {
      if (own.some((c) => !isBuur(state, c))) return { de: 'Du bist dran: Trumpf bedienen', en: 'Your turn: follow with a trump' };
      return own.length ? { de: 'Du hast nur den Buur: Spiel, was du willst', en: 'The Buur is your only trump: play any card' } : { de: 'Kein Trumpf: Du darfst jede Karte spielen', en: 'No trumps: play any card' };
    }
    if (own.length) return playable(state, seat).some((c) => c[0] === t) ? { de: `Du bist dran: ${w.de} bedienen oder stechen`, en: `Your turn: follow ${w.en} or play a trump` } : { de: `Du bist dran: ${w.de} bedienen${add.de}`, en: `Your turn: follow ${w.en}${add.en}` };
    return t && hand.some((c) => c[0] === t) ? { de: `Kein ${w.de}: Stich mit Trumpf oder wirf ab`, en: `No ${w.en}: play a trump or discard` } : { de: `Kein ${w.de}: Du darfst jede Karte spielen`, en: `No ${w.en}: play any card` };
  }

  /** Warum eine Karte nicht geht. */
  function blocked(state, seat) {
    const may = playable(state, seat);
    const lead = state.trick[0]?.card[0];
    const t = trumpOf(state.game);
    const why = {};
    for (const c of state.hands[seat]) {
      if (may.includes(c)) continue;
      if (lead === t) why[c] = { de: 'Trumpf ist ausgespielt, du musst Trumpf bedienen', en: 'Trumps were led, you must play a trump' };
      else if (c[0] === t) why[c] = { de: 'Untertrumpfen ist verboten: Im Stich liegt schon ein höherer Trumpf', en: 'No undertrumping: there is already a higher trump in the trick' };
      else why[c] = may.some((x) => x[0] === t) ? { de: `Du musst ${suitWord(lead).de} bedienen oder stechen`, en: `You must follow ${suitWord(lead).en} or play a trump` } : { de: `Du musst ${suitWord(lead).de} bedienen`, en: `You must follow ${suitWord(lead).en}` };
    }
    return why;
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, arg] = actionId.split(/:(.*)/);
    if (verb === 'schieben') return { de: 'dein Blatt hat keine starke Farbe', en: 'your hand has no strong suit' };
    if (verb === 'trumpf') {
      if (state.art === 'coiffeur') return { de: 'das Feld passt am besten zu deinem Blatt', en: 'that box suits your hand best' };
      return SUIT_NAMES[arg] ? { de: 'damit holt ihr wohl am meisten Punkte', en: 'this should win you the most points' } : { de: 'dafür hast du die passenden hohen oder tiefen Karten', en: 'you hold the right high or low cards for it' };
    }
    if (verb === 'weiter') return state.phase === 'steigern' ? { de: 'mehr gibt dein Blatt nicht her', en: 'your hand is not worth more' } : { de: 'verdoppeln wäre zu riskant', en: 'doubling would be too risky' };
    if (verb === 'farbe') return { de: 'damit seid ihr am stärksten', en: 'this is your strongest choice' };
    if (verb === 'bieten') return { de: 'so viel ist mit deinem Partner zu schaffen', en: 'you and your partner can make that much' };
    if (verb === 'ansage') return { de: 'so viel holt dein Blatt ungefähr', en: 'your hand should win about that much' };
    if (verb === 'weisen') return { de: 'das kann nur Punkte bringen', en: 'it can only gain points' };
    if (verb === 'still') return { de: 'jemand hat schon Höheres gemeldet', en: 'someone has already declared higher' };
    if (verb === 'kontra') return { de: 'du stehst gut, dann zählt alles doppelt', en: 'you are strong, and then everything counts double' };
    if (verb === 'bedanken') return { de: 'ihr habt das Ziel erreicht', en: 'your side has reached the target' };
    if (verb !== 'karte') return null;
    const { trick, game } = state;
    if (playable(state, seat).length === 1) return { de: 'etwas anderes darfst du nicht spielen', en: 'it is the only card you may play' };
    const t = trumpOf(game);
    const p = (c) => eyes(c, game, state.opt);
    const all = trick.concat({ seat, card: arg });
    const w = winnerOf(state, all);
    const n = sum(all, (x) => p(x.card));
    if (state.art === 'differenzler') {
      const left = state.guess[seat] - state.pts[seat];
      if (!trick.length) return left > 0 ? { de: 'du brauchst noch Punkte', en: 'you still need points' } : { de: 'so bleibst du am ehesten bei deiner Ansage', en: 'this keeps you closest to your prediction' };
      return w === seat ? (left > 0 ? { de: 'du brauchst noch Punkte', en: 'you still need points' } : { de: 'dieser Stich kostet dich am wenigsten', en: 'this trick costs you least' }) : left > 0 ? { de: 'dieser Stich passt nicht zu deiner Ansage', en: 'this trick does not fit your prediction' } : { de: 'du hast schon genug Punkte', en: 'you already have enough points' };
    }
    if (!trick.length) {
      const out = SEATS.filter((s) => s !== seat).flatMap((s) => state.hands[s]);   // was die anderen zusammen noch haben, kann jeder ausrechnen
      const sure = !out.some((c) => c[0] === arg[0] && power(state, c, arg) > power(state, arg, arg));
      if (arg[0] === t) return !out.some((c) => c[0] === t) ? { de: 'Trumpf hast nur noch du, das ist ein sicherer Stich', en: 'only you have trumps left, so this trick is safe' } : sure ? { de: 'höher ist kein Trumpf mehr, und die Gegner müssen Trumpf zugeben', en: 'no trump is higher, and the opponents have to give up trumps' } : { de: 'so ziehst du Trümpfe', en: 'this draws trumps' };
      if (sure) return t && out.some((c) => c[0] === t) ? { de: 'höher ist keine Karte dieser Farbe mehr', en: 'no card of that suit is higher' } : { de: 'das ist ein sicherer Stich', en: 'that is a sure trick' };
      return { de: 'damit gibst du am wenigsten preis', en: 'this gives the least away' };
    }
    if (w === seat) return trick.length === 3 ? { de: `damit holst du ${n} Punkte`, en: `this wins ${n} points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
    if (team(w) === team(seat)) return p(arg) >= 4 ? { de: 'dein Partner liegt vorn, gib ihm Punkte', en: 'your partner is winning, add points' } : { de: 'dein Partner liegt schon vorn', en: 'your partner is already winning' };
    return p(arg) >= 8 ? (trick.length < 3 ? { de: 'den Stich holt wohl noch dein Partner', en: 'your partner will probably still win this trick' } : { de: 'andere Karten sind dir später mehr wert', en: 'your other cards are worth more to you later' }) : { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
  }

  /* ---------------------------------------------------------------- Abrechnung */
  /** Rechenweg eines Teams, Zeile für Zeile. */
  function teamLines(state, t) {
    const l = ledger(state, t);
    const name = pairName(t);
    const f = factor(state);
    const kind = nameOf(field(state.game.type));
    const lines = [{ label: { de: `Stiche: ${name.de}`, en: `Tricks: ${name.en}` }, value: String(l.stich) }];
    if (l.match) lines.push({ label: l.match === 200 ? { de: 'Kontermatch: alle Stiche gegen den Ansager', en: 'Counter-match: every trick against the declarer' } : { de: 'Match: alle neun Stiche', en: 'Match: all nine tricks' }, value: `+${l.match}` });
    const times = f > 1 && l.stich + l.match + l.weis + l.stoeck > 0 ? { label: state.kontra.length ? { de: `Faktor ${kind.de} mit ${state.kontra.length > 1 ? 'Rekontra' : 'Kontra'}`, en: `Factor ${kind.en} with ${state.kontra.length > 1 ? 'rekontra' : 'kontra'}` } : { de: `Faktor ${kind.de}`, en: `Factor ${kind.en}` }, value: `× ${f}` } : null;
    if (times && state.opt.weiseinfach) lines.push(times);
    const extra = state.opt.weiseinfach ? doubled(state) : 1;
    if (l.weis) lines.push({ label: { de: 'Weis', en: 'Melds' }, value: `+${l.weis * extra}` });
    if (l.stoeck) lines.push({ label: { de: 'Stöck: König und Dame in Trumpf', en: 'Stöck: king and queen of trumps' }, value: `+${l.stoeck * extra}` });
    if (times && !state.opt.weiseinfach) lines.push(times);
    return lines;
  }
  const wrong = (state) => ({ de: state.falsch ? `Zu früh bedankt: {s${state.foul}}` : `Falsche Karte: {s${state.foul}}`, en: state.falsch ? `Thanked too early: {s${state.foul}}` : `Wrong card: {s${state.foul}}` });

  function resultSchieber(state) {
    let p = [worth(state, 0), worth(state, 1)];
    let lines = [...teamLines(state, 0), ...teamLines(state, 1)];
    const notes = [];
    let win = p[0] === p[1] ? null : p[0] > p[1] ? 0 : 1;
    let title;
    if (state.foul !== null) {
      win = 1 - team(state.foul);
      p = [0, 1].map((t) => (t === win ? 157 * factor(state) : 0));
      lines = [{ label: wrong(state), value: String(p[win]) }];
      title = { de: `Alle Punkte bekommen: ${pairName(win).de}`, en: `All the points: ${pairName(win).en}` };
    } else if (state.dank !== null) {
      win = state.dank;
      title = { de: `Bedankt! Am Ziel: ${pairName(win).de}`, en: `Thank you! At the target: ${pairName(win).en}` };
      if (state.winners.length < 9) notes.push({ de: 'Wer das Ziel erreicht, bedankt sich. Der Rest der Runde wird nicht mehr gespielt.', en: 'Whoever reaches the target says thank you. The rest of the round is not played.' });
    } else title = win === null ? { de: `Gleichstand mit ${p[0]} Punkten`, en: `A draw at ${p[0]} points` } : { de: `${pairName(win).de}: ${p[win]} zu ${p[1 - win]}`, en: `${pairName(win).en}: ${p[win]} to ${p[1 - win]}` };
    const all = [0, 1].map((t) => state.base[t] + p[t]);
    if (state.goal && all[0] !== all[1] && Math.max(...all) >= state.goal) {
      const loser = all[0] > all[1] ? 1 : 0;
      if (all[loser] < state.goal / 2) notes.push({ de: `Nicht einmal die Hälfte geschafft: ${pairName(loser).de}. Das nennt man Schneider.`, en: `Not even halfway: ${pairName(loser).en}. That is called Schneider.` });
    }
    return { points: SEATS.map((s) => p[team(s)]), winners: SEATS.filter((s) => team(s) === win), ...(win === null ? { aside: SEATS } : { total: String(p[win]), totalSeat: win }), title, lines, notes };
  }

  function resultCoiffeur(state) {
    const t = team(state.game.seat);
    const key = field(state.game.type);
    const f = factor(state);
    const got = state.foul === null ? worth(state, t) : team(state.foul) === t ? 0 : 157 * f;
    const sheet = state.sheet.map((x) => ({ ...x }));
    sheet[t][key] = got;
    const open = (x) => LADDER.slice(0, FIELDS[state.opt.felder]).filter((k) => !(k in sheet[x]));
    const names = (x, lang) => open(x).map((k) => `${nameOf(k)[lang]} ×${LADDER.indexOf(k) + 1}`).join(', ');
    return {
      points: SEATS.map((s) => (team(s) === t ? got : 0)), winners: SEATS.filter((s) => team(s) === (got / f > 78 ? t : 1 - t)),
      title: { de: `${pairName(t).de}: ${nameOf(key).de} bringt ${got} Punkte`, en: `${pairName(t).en}: ${nameOf(key).en} scores ${got} points` },
      lines: state.foul === null ? teamLines(state, t) : [{ label: wrong(state), value: String(got) }], total: String(got), totalSeat: state.game.seat,
      notes: [0, 1].filter((x) => open(x).length).map((x) => ({ de: `${pairName(x).de}, noch offen: ${names(x, 'de')}.`, en: `${pairName(x).en}, still open: ${names(x, 'en')}.` })),
      carry: { sheet }, matchOver: !open(0).length && !open(1).length,
    };
  }

  function resultDifferenzler(state) {
    const { foul, guess, pts, round, opt } = state;
    const off = SEATS.map((s) => (foul !== null ? (s === foul ? 157 : 0) : Math.abs(pts[s] - guess[s])));
    const best = SEATS.filter((s) => off[s] === Math.min(...off));
    const who = best.map((s) => `{s${s}}`).join(', ');
    return {
      points: off.map((d) => (d ? -d : 0)), winners: best,
      lines: foul !== null ? [{ label: wrong(state), value: '−157' }] : SEATS.map((s) => ({ label: { de: `{s${s}}: ${guess[s]} angesagt, ${pts[s]} geholt`, en: `{s${s}}: predicted ${guess[s]}, won ${pts[s]}` }, value: off[s] ? `−${off[s]}` : '0' })),
      title: foul !== null ? { de: `Foul: {s${foul}}`, en: `Foul: {s${foul}}` } : off[best[0]] === 0 ? { de: `Genau getroffen: ${who}`, en: `Spot on: ${who}` } : { de: `Am nächsten dran: ${who}`, en: `Closest: ${who}` },
      notes: [round < opt.runden ? { de: `Runde ${round} von ${opt.runden}. Am Ende gewinnt, wer insgesamt am wenigsten danebenlag.`, en: `Round ${round} of ${opt.runden}. In the end, whoever was off by the least in total wins.` } : { de: 'Das war die letzte Runde.', en: 'That was the last round.' }],
      matchOver: round >= opt.runden,
    };
  }

  function resultSidi(state) {
    const t = team(state.game.seat);
    const { points, type } = state.bid;
    const got = [0, 1].map((x) => { const l = ledger(state, x); return state.foul === null ? l.stich + l.match : 0; });
    const made = state.foul === null ? got[t] >= points : team(state.foul) !== t;
    const win = made ? t : 1 - t;
    const bonus = points * doubled(state);
    const p = got.map((n, x) => n + (x === win ? bonus : 0));
    const lines = [{ label: { de: `Gebot mit ${nameOf(type).de}: ${pairName(t).de}`, en: `Bid with ${nameOf(type).en}: ${pairName(t).en}` }, value: String(points) }];
    if (state.foul !== null) lines.push({ label: wrong(state), value: '0' }); else for (const x of [0, 1]) lines.push({ label: { de: `Geholt: ${pairName(x).de}`, en: `Won: ${pairName(x).en}` }, value: String(got[x]) });
    lines.push({ label: { de: `Gebot${state.kontra.length ? ` ×${doubled(state)}` : ''} bekommen: ${pairName(win).de}`, en: `Bid${state.kontra.length ? ` ×${doubled(state)}` : ''} scored by: ${pairName(win).en}` }, value: `+${bonus}` });
    return { points: SEATS.map((s) => p[team(s)]), winners: SEATS.filter((s) => team(s) === win), title: made ? { de: `Gebot geschafft: ${pairName(t).de}`, en: `Bid made: ${pairName(t).en}` } : { de: `Gebot verfehlt: ${pairName(t).de}`, en: `Bid missed: ${pairName(t).en}` }, lines, total: String(p[win]), totalSeat: win };
  }

  /* ---------------------------------------------------------------- */
  return {
    explain,
    /* Für ai.js und Tests */
    melds, compare, eyes, contracts, choices, factorOf, factor, isDown, trumpOf, worth, expect, bestWeis,

    setup(ctx) {
      const o = ctx.options;
      const art = o.art || 'schieber';
      const schieber = art === 'schieber';
      const co = art === 'coiffeur';
      const boxes = FIELDS[o.felder] || 7;
      const opt = {
        faktoren: o.faktoren || 'klassisch', doppelt: o.doppelt || 'schilten', slalomfaktor: o.slalomfaktor || 4, obenunten: !schieber || o.obenunten !== false,
        slalom: co ? boxes >= 7 : !!o.slalom, gusti: co ? boxes >= 9 : !!o.gusti, mary: co ? boxes >= 9 : !!o.mary, wechsel: o.wechsel || 4, undenwert: o.undenwert || 'sechs',
        weisen: schieber ? o.weisen || 'hoechster' : co && o.coiffeurweis ? 'hoechster' : 'ohne', weisstich: !!o.weisstich, vierkleine: !!o.vierkleine, langefolge: o.langefolge || 'steigend', doppelweis: !!o.doppelweis, weisunten: o.weisunten !== false,
        stoeck: schieber ? o.stoeck !== false : co && !!o.coiffeurweis, weiseinfach: schieber && !!o.weiseinfach,
        match: art === 'differenzler' ? 0 : art === 'sidi' ? 100 : o.match ?? 100, kontermatch: schieber && !!o.kontermatch, untertrumpf: o.untertrumpf || 'nurtrumpf',
        kontra: art === 'sidi' ? o.doppeln !== false : schieber && !!o.kontra, ausspiel: o.ausspiel || 'vorhand', bedanken: schieber ? o.bedanken || 'sofort' : 'ende', reihe: o.reihenfolge || 'weis',
        felder: o.felder || 'mittel', runden: o.runden || 8, offen: art === 'differenzler' && !!o.offen, trumpfwahl: o.trumpfwahl || 'aufdecken',
      };
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
      const hands = SEATS.map((s) => cards.slice(s * 9, s * 9 + 9));
      const step = o.richtung === 'mit' ? 1 : 3;                                 // gejasst wird gegen den Uhrzeigersinn
      // In der ersten Runde beginnt, wer eine bestimmte Karte hat.
      const start = ctx.round === 1 && art !== 'differenzler' ? { schellen: 'D7.0', rosen: 'HT.0' }[o.erste ?? 'schellen'] : null;
      const first = start ? SEATS.find((s) => hands[s].includes(start)) : (ctx.dealer + step) % 4;
      const state = {
        phase: art === 'sidi' ? 'steigern' : art === 'differenzler' ? 'schaetzen' : 'ansage', art, opt, step, first, turn: first, dealer: (first - step + 4) % 4, round: ctx.round || 1,
        goal: ctx.goal || null, base: [ctx.totals?.[0] || 0, ctx.totals?.[1] || 0], hands, pushed: false, game: null, kontra: [], nein: [],
        trick: [], log: [], winners: [], pts: [0, 0, 0, 0], tricks: [0, 0, 0, 0], weis: [null, null, null, null], weisen: null, stoeck: null, shown: start ? { [start]: first } : {}, up: null,
        sheet: co ? ctx.carry?.sheet || [{}, {}] : null, guess: [null, null, null, null], bid: null, bids: [null, null, null, null], pick: null, passes: 0, dank: null, foul: null, falsch: false,
      };
      if (art === 'differenzler') {
        let type = ['C', 'S', 'H', 'D', 'oben', 'unten'][(state.round - 1) % (opt.trumpfwahl === 'reihe6' ? 6 : 4)];
        if (opt.trumpfwahl === 'aufdecken') { state.up = hands[state.dealer][8]; state.shown[state.up] = state.dealer; type = state.up[0]; }   // die letzte Karte des Gebers liegt offen
        state.game = { type, seat: null, factor: 1, turn: opt.wechsel };
      }
      ctx.emit({ type: 'deal' });
      return state;
    },

    turn(state) {
      const { phase } = state;
      if (phase === 'ansage' || phase === 'steigern') return state.turn;
      if (phase === 'schaetzen') return state.opt.offen ? seatOrder(state).find((s) => state.guess[s] === null) : SEATS.filter((s) => state.guess[s] === null);
      if (phase === 'kontra') return mayDouble(state);
      return phase === 'play' && state.trick.length < 4 ? state.turn : null;
    },

    auto(state) {
      if (state.phase === 'neu') return { id: 'neu', delay: 2000 };
      if (state.phase === 'zeigen') return { id: 'gesehen', delay: 3600 };
      return state.phase === 'play' && state.trick.length === 4 ? { id: 'einsammeln', delay: 1250 } : null;
    },

    legal(state, seat) {
      const { phase, opt } = state;
      if (phase === 'ansage') {
        if (seat !== state.turn) return [];
        if (state.pick) return ways('trumpf');
        const other = { de: 'Oder', en: 'Or' };
        const out = kinds(choices(state, seat)).map((t) => {
          const f = factorOf(state, t);
          const n = nameOf(t);
          return { id: `trumpf:${t}`, label: f > 1 || state.sheet ? { de: `${n.de} ×${f}`, en: `${n.en} ×${f}` } : n, ...(SUIT_NAMES[t] ? { icon: t, group: { de: 'Trumpf', en: 'Trumps' } } : { tone: 'blue', group: other }) };
        });
        if (!state.pushed) out.push({ id: 'schieben', label: { de: 'Schieben', en: 'Push' }, tone: 'gold', group: other });
        return out;
      }
      if (phase === 'steigern') {
        if (seat !== state.turn) return [];
        if (state.pick === 'slalom') return ways('farbe');
        if (state.pick) {
          return BIDS.filter((n) => !state.bid || n > state.bid.points).map((n) => ({ id: `bieten:${n}`, value: n, scale: 'gebot', tone: 'gold', label: n === 257 ? { de: 'Match bieten (257)', en: 'Bid a match (257)' } : { de: `${n} bieten`, en: `Bid ${n}` }, ...(n === 257 ? { mark: { de: 'Match', en: 'Match' } } : {}) }))
            .concat({ id: 'zurueck', label: { de: 'Zurück', en: 'Back' }, tone: 'muted' });
        }
        const out = kinds(contracts(state)).map((t) => ({ id: `farbe:${t}`, label: nameOf(t), ...(SUIT_NAMES[t] ? { icon: t, group: { de: 'Bieten mit Trumpf', en: 'Bid with trumps' } } : { tone: 'blue', group: { de: 'Oder', en: 'Or' } }) }));
        out.push({ id: 'weiter', label: { de: 'Weiter', en: 'Pass' }, tone: 'muted', pace: 0.7, group: { de: 'Oder', en: 'Or' } });
        return out;
      }
      if (phase === 'schaetzen') {
        if (state.guess[seat] !== null || (opt.offen && seat !== this.turn(state))) return [];
        return Array.from({ length: 158 }, (_, n) => ({ id: `ansage:${n}`, value: n, scale: 'ansage', tone: 'gold', label: { de: `${n} ansagen`, en: `Predict ${n}` }, ...(n === 40 ? { start: true } : {}), ...([0, 40, 80, 120].includes(n) ? { mark: String(n) } : {}) }));
      }
      if (phase === 'kontra') {
        if (!mayDouble(state).includes(seat)) return [];
        return [{ id: 'weiter', label: { de: 'Nein, spielen', en: 'No, play on' }, tone: 'muted', pace: 0.5 }, { id: 'kontra', label: state.kontra.length ? { de: 'Rekontra (noch mal doppelt)', en: 'Rekontra (double again)' } : { de: 'Kontra (doppelt)', en: 'Kontra (double)' }, tone: 'red' }];
      }
      if (phase !== 'play' || state.trick.length === 4) return [];
      const out = [];
      if (seat === state.turn) {
        if (asksWeis(state, seat)) {
          const list = melds(state.hands[seat], opt);
          const n = sum(list, (x) => x.points);
          out.push({ id: 'weisen', label: { de: `Weisen: ${list.map((x) => meldName(x).de).join(' und ')} (${n})`, en: `Declare ${list.map((x) => meldName(x).en).join(' and ')} (${n})` }, tone: 'gold' }, { id: 'still', label: { de: 'Nicht weisen', en: 'Keep quiet' }, tone: 'muted' });
        } else for (const card of playable(state, seat)) out.push({ id: `karte:${card}`, card });
      }
      // Selbst bedanken: Der Knopf steht da, sobald das Ziel in dieser Runde erreichbar ist.
      if (opt.bedanken === 'selbst' && state.goal && state.base[team(seat)] + 157 * factor(state) >= state.goal) {
        out.push({ id: 'bedanken', label: { de: 'Bedanken', en: 'Say thank you' }, tone: 'green', quiet: true, confirm: { de: `Habt ihr zusammen ${state.goal} Punkte? Wenn nicht, bekommen die Gegner alle Punkte dieser Runde.`, en: `Do you two really have ${state.goal} points? If not, your opponents get all the points of this round.` } });
      }
      return out;
    },

    tempting(state, seat) {
      if (state.phase !== 'ansage' || !state.pushed || state.pick || seat !== state.turn) return [];
      return [{ id: 'schieben', label: { de: 'Schieben', en: 'Push' }, tone: 'gold', group: { de: 'Oder', en: 'Or' }, why: { de: 'Dein Partner hat schon geschoben, jetzt musst du wählen', en: 'Your partner has already pushed, now you have to choose' } }];
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(/:(.*)/);
      const { phase, opt } = state;
      const say = (sound, de, en) => ctx.emit({ type: 'say', sound, seat, text: { de, en } });

      if (phase === 'ansage') {
        if (arg === 'slalom' || verb === 'zurueck') { state.pick = arg || null; return; }
        state.pick = null;
        if (verb === 'schieben') { state.pushed = true; state.turn = (seat + 2) % 4; say('slide', 'Geschoben!', 'I push!'); return; }
        begin(state, arg, seat);
        const n = nameOf(field(arg));
        if (SUIT_NAMES[arg]) say('announce', `${n.de} ist Trumpf!`, `${n.en} are trumps!`); else say('announce', `${n.de}!`, `${n.en}!`);
        return;
      }
      if (phase === 'neu') {
        const cards = kit.shuffle(state.hands.flat(), ctx.rng);
        Object.assign(state, { phase: 'steigern', hands: SEATS.map((s) => cards.slice(s * 9, s * 9 + 9)), turn: state.first, bids: [null, null, null, null], passes: 0, shown: {} });
        ctx.emit({ type: 'deal' });
        return;
      }
      if (phase === 'steigern') {
        if (verb === 'farbe' || verb === 'zurueck') { state.pick = arg || null; return; }
        if (verb === 'weiter') { state.passes += 1; state.bids[seat] ||= 'weiter'; say('pass', 'Weiter', 'Pass'); } else {
          const n = nameOf(field(state.pick));
          state.bid = { seat, points: Number(arg), type: state.pick };
          state.bids[seat] = { points: Number(arg), type: state.pick };
          state.passes = 0;
          say('bid', `${arg} mit ${n.de}`, `${arg}, ${n.en}`);
        }
        state.pick = null;
        state.turn = (seat + state.step) % 4;
        if (state.bid && (state.passes === 3 || state.bid.points === BIDS.at(-1))) begin(state, state.bid.type, state.bid.seat);
        else if (state.passes === 4) state.phase = 'neu';
        return;
      }
      if (phase === 'schaetzen') {
        state.guess[seat] = Number(arg);
        if (opt.offen) say('bid', arg, arg); else say('bid', 'Angesagt', 'Done');
        if (state.guess.every((x) => x !== null)) state.phase = 'play';
        return;
      }
      if (phase === 'kontra') {
        if (verb === 'kontra') {
          const word = state.kontra.length ? 'Rekontra!' : 'Kontra!';
          say(state.kontra.length ? 'redouble' : 'double', word, word);
          state.kontra.push(seat);
          state.nein = [];
        } else state.nein.push(seat);
        if (state.kontra.length === 2 || !mayDouble(state).length) { state.phase = 'play'; state.nein = []; }
        return;
      }
      if (phase === 'zeigen') { state.phase = 'play'; return; }

      if (verb === 'bedanken') {
        if (state.base[team(seat)] + worth(state, team(seat)) >= state.goal) { finishThanks(state, ctx, team(seat), seat); return; }
        state.foul = seat; state.falsch = true; state.phase = 'end';
        say('bust', 'Oh, verzählt', 'Oh, I miscounted');
        return;
      }
      if (verb === 'weisen') {
        state.weis[seat] = melds(state.hands[seat], opt);
        const n = meldName(state.weis[seat][0]);
        say('announce', `${n.de}!`, `${upper(n.en)}!`);
        return;
      }
      if (verb === 'still') { state.weis[seat] = []; return; }

      if (verb === 'karte') {
        const t = trumpOf(state.game);
        state.weis[seat] ||= [];
        state.hands[seat] = state.hands[seat].filter((c) => c !== arg);
        state.trick.push({ seat, card: arg });
        state.log.push({ seat, card: arg });
        state.turn = (seat + state.step) % 4;
        // Stöck: König und Dame in Trumpf aus einer Hand, sie zählen mit der zweiten Karte.
        const other = opt.stoeck && arg[0] === t ? { K: 'Q', Q: 'K' }[arg[1]] : null;
        if (other && state.log.some((x) => x.seat === seat && x.card === `${t}${other}.0`)) {
          state.stoeck = seat;
          ctx.emit({ type: 'bonus', sound: 'pair', seat, text: { de: 'Stöck', en: 'Stöck' }, value: 20 });
          thank(state, ctx, [team(seat)]);
        }
        return;
      }

      if (verb === 'einsammeln') {
        const { trick, game } = state;
        const winner = winnerOf(state, trick);
        const t = team(winner);
        const last = state.winners.length === 8;
        const gain = sum(trick, (x) => eyes(x.card, game, opt)) + (last ? LAST : 0);
        const open = !state.winners.length && state.weis.some((w) => w.length);
        state.trick = [];
        state.turn = winner;
        ctx.emit({ type: 'trick', seat: winner, value: opt.bedanken === 'selbst' ? 0 : gain });
        const count = () => {
          state.pts[winner] += gain; state.tricks[winner] += 1; state.winners.push(winner);
          thank(state, ctx, [t, 1 - t]);
        };
        const settle = () => {
          const best = bestWeis(state);
          const good = SEATS.filter((s) => opt.weisen === 'alle' || team(s) === team(best.seat));
          state.weisen = [0, 1].map((x) => sum(good.filter((s) => team(s) === x), (s) => sum(state.weis[s], (w) => w.points)));
          for (const s of good) for (const w of state.weis[s]) for (const c of w.cards) state.shown[c] = s;
          state.phase = 'zeigen';
          thank(state, ctx, [team(best.seat), 1 - team(best.seat)]);
        };
        // „Stöck, Weis, Stich“: In dieser Reihenfolge wird gezählt, wenn beide Teams nahe am Ziel sind.
        if (!open) count(); else if (opt.reihe === 'weis') { settle(); if (state.phase !== 'end') count(); } else { count(); if (state.phase !== 'end') settle(); }
        if (state.phase === 'end' || !last) return;
        state.phase = 'end';
        const l = ledger(state, t);
        if (l.match) ctx.emit({ type: 'bonus', sound: 'big', seat: winner, text: { de: 'Match!', en: 'Match!' }, value: l.match });
      }
    },

    /** Falsche Karte bei der Spielhilfe „Foul“: Die Runde ist für die eigene Seite verloren. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'end'; } },

    result(state) {
      if (state.phase !== 'end') return null;
      const r = { schieber: resultSchieber, coiffeur: resultCoiffeur, differenzler: resultDifferenzler, sidi: resultSidi }[state.art](state);
      const feats = SEATS.map((s) => (state.foul !== null ? [] : [                // besondere Erfolge (paket.json, feats)
        inPairs(state) && ledger(state, team(s)).tricks === 9 && 'match',
        state.weisen?.[team(s)] > 0 && state.weis[s].some((w) => w.points >= 100) && 'hundert',
        state.art === 'differenzler' && state.guess[s] === state.pts[s] && 'genau',
        state.stoeck === s && r.winners.includes(s) && 'stoeck',
        inPairs(state) && ledger(state, team(s)).stich >= 135 && 'satt',
      ].filter(Boolean)));
      return { ...r, ...(feats.some((f) => f.length) ? { feats } : {}), nextDealer: (state.dealer + state.step) % 4 };
    },

    view(state, seat) {
      const { phase, game, trick, opt, art } = state;
      const active = this.turn(state);
      const me = seat >= 0 && (Array.isArray(active) ? active.includes(seat) : seat === active);
      const hush = opt.bedanken === 'selbst' && phase !== 'end';                  // wer selbst mitzählt, sieht die Punkte dieser Runde nicht
      const mine = seat >= 0 ? team(seat) : 0;
      const zones = [];
      const table = new Set();                                                    // offen ausgelegte Karten verlassen so lange die Hand
      if (phase === 'zeigen') {
        for (const s of seatOrder(state)) (state.weisen[team(s)] ? state.weis[s] : []).forEach((w, i) => {
          const cards = w.cards.filter((c) => !table.has(c));
          cards.forEach((c) => table.add(c));
          const n = meldName(w);
          zones.push({ id: `weis${s}-${i}`, kind: 'row', label: { de: `{s${s}}: ${n.de}, ${w.points}`, en: `{s${s}}: ${n.en}, ${w.points}` }, cards: cards.map((c) => show(c, { from: `hand${s}` })) });
        });
      } else if (phase === 'schaetzen' && state.up) {
        table.add(state.up);                                                      // die letzte Karte des Gebers bestimmt den Trumpf
        zones.push({ id: 'trumpf', kind: 'row', label: { de: 'Letzte Karte: Trumpf', en: 'Last card: trumps' }, cards: [show(state.up)] });
      }
      const found = me && asksWeis(state, seat) ? melds(state.hands[seat], opt) : [];
      for (const s of SEATS) {
        const hand = state.hands[s].filter((c) => !table.has(c));
        const mark = (c) => { const k = s === seat ? found.findIndex((w) => w.cards.includes(c)) : -1; return k < 0 ? {} : { set: k % 4 + 1 }; };
        zones.push({ id: `hand${s}`, kind: 'hand', owner: s, cards: s === seat || phase === 'end' ? sortHand(hand, game).map((c) => show(c, mark(c))) : hide(hand.length, `h${s}-`) });
      }
      if (phase !== 'zeigen') zones.push({ id: 'stich', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });

      const seats = SEATS.map((s) => {
        const badges = [];
        const add = (text, tone, icon) => badges.push({ text, tone, ...(icon ? { icon } : {}) });
        if (phase === 'ansage' && state.pushed && s === state.first) add({ de: 'Schiebt', en: 'Pushed' }, 'muted');
        if (phase === 'steigern' || phase === 'neu') {
          const b = state.bids[s];
          if (b === 'weiter') add({ de: 'Weiter', en: 'Pass' }, 'muted');
          else if (b) add(SUIT_NAMES[b.type] ? String(b.points) : { de: `${b.points} ${NAMES[field(b.type)].de}`, en: `${b.points} ${NAMES[field(b.type)].en}` }, state.bid?.seat === s ? 'gold' : 'muted', SUIT_NAMES[b.type] ? b.type : null);
        }
        if (game && game.seat === s) add(art === 'sidi' ? { de: `Gebot ${state.bid.points}`, en: `Bid ${state.bid.points}` } : trumpOf(game) ? { de: 'Trumpf', en: 'Trumps' } : NAMES[field(game.type)], 'gold');
        if (state.kontra.includes(s)) add(state.kontra[0] === s ? 'Kontra' : 'Rekontra', 'red');
        // Bis zum Vergleich steht da, was gemeldet wurde.
        if (state.weis[s]?.length && !state.weisen) { const n = meldName(state.weis[s][0]); add({ de: n.de, en: upper(n.en) }, 'blue'); }
        if (state.stoeck === s) add('Stöck', 'green');
        if (state.guess[s] !== null) add(s === seat || opt.offen || phase === 'end' ? { de: `Ansage ${state.guess[s]}`, en: `Predicts ${state.guess[s]}` } : { de: 'Angesagt', en: 'Predicted' }, s === seat ? 'gold' : 'muted');
        return { cards: state.hands[s].length, tricks: state.tricks[s], ...(art === 'differenzler' ? { points: state.pts[s] } : {}), badges };
      });

      const facts = [];
      if (game) {
        const t = trumpOf(game);
        facts.push(t ? { label: { de: 'Trumpf', en: 'Trumps' }, value: nameOf(t), icon: t } : { label: { de: 'Spiel', en: 'Game' }, value: NAMES[field(game.type)] });
        if (!t && phase === 'play') facts.push({ label: { de: 'Stich', en: 'Trick' }, value: isDown(game, state.winners.length) ? { de: 'tief gewinnt', en: 'low wins' } : { de: 'hoch gewinnt', en: 'high wins' } });
      }
      if (state.weisen && !hush) for (const t of [mine, 1 - mine]) if (state.weisen[t]) facts.push({ label: t === mine ? { de: 'Euer Weis', en: 'Your melds' } : { de: 'Weis der Gegner', en: 'Their melds' }, value: String(state.weisen[t]) });
      if (state.sheet) { const left = (t) => FIELDS[opt.felder] - Object.keys(state.sheet[t]).length; facts.push({ label: { de: 'Offene Felder', en: 'Open boxes' }, value: { de: `ihr ${left(mine)}, sie ${left(1 - mine)}`, en: `you ${left(mine)}, they ${left(1 - mine)}` } }); }

      let score = null;
      let meters = [];
      const sides = [{ de: 'Ihr', en: 'You two' }, { de: 'Gegner', en: 'Opponents' }];
      const raw = (t) => { const l = ledger(state, t); return l.stich + l.match + l.weis + l.stoeck; };
      const bars = (fn, max, goal) => [mine, 1 - mine].map((t, i) => ({ label: sides[i], value: fn(t), max, goal: typeof goal === 'function' ? goal(t) : goal, mine: i === 0 }));
      if (art === 'differenzler') {
        if (seat >= 0 && state.guess[seat] !== null) meters = [{ label: { de: 'Deine Punkte', en: 'Your points' }, value: state.pts[seat], max: 157, goal: state.guess[seat], mine: true }];
      } else if (hush) meters = bars((t) => state.base[t], state.goal || 1000, state.goal || 1000);
      else {
        const t = art === 'coiffeur' && game ? team(game.seat) : mine;
        if (game && art !== 'sidi' && !opt.weiseinfach) score = { left: raw(t), right: factor(state), op: '×', total: worth(state, t), leftLabel: t === mine ? { de: 'Eure Punkte', en: 'Your points' } : { de: 'Punkte der Gegner', en: 'Their points' }, rightLabel: { de: 'Faktor', en: 'Factor' } };
        if (art === 'sidi' && game) { const need = state.bid.points; meters = bars(raw, need > 157 ? 257 : 157, (x) => (x === team(game.seat) ? need : Math.max(1, 158 - need))); }
        else if (state.goal) meters = bars((x) => state.base[x] + (art === 'schieber' ? worth(state, x) : 0), state.goal, state.goal);
        else if (art === 'schieber' && game) meters = bars((x) => worth(state, x), 157 * factor(state), 79 * factor(state));
      }

      const n = state.winners.length;
      const length = art === 'differenzler' ? opt.runden : state.sheet ? 2 * FIELDS[opt.felder] : 0;
      return {
        ...(length ? { round: { de: `Runde ${state.round} von ${length}`, en: `Round ${state.round} of ${length}` } } : {}),
        phase, prompt: prompt(state, seat, active), tip: me ? tip(state, seat) : null, dealer: state.dealer, seats, zones, facts, score, meters,
        ...(me && phase === 'play' && !found.length ? { why: blocked(state, seat) } : {}),
        lastTrick: n ? { winner: state.winners[n - 1], cards: state.log.slice((n - 1) * 4, n * 4).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    /** Verteilt neu, was seat nicht sehen kann. Beachtet Fehlfarben, gezeigte Karten und gemeldete Weise. */
    determinize(state, seat, rng) {
      const s = kit.clone(state);
      if (s.phase === 'end') return s;
      if (s.turn !== seat) s.pick = null;
      const others = SEATS.filter((x) => x !== seat);
      const pool = others.flatMap((o) => s.hands[o]);
      const room = SEATS.map((o) => s.hands[o].length);
      const gone = s.game ? voids(s) : SEATS.map(() => ({}));
      const buur = `${trumpOf(s.game)}J.0`;
      const may = (card, o) => (s.shown[card] !== undefined ? s.shown[card] === o : !gone[o][card[0]] || card === buur);
      const options = new Map(pool.map((c) => [c, others.filter((o) => may(c, o))]));
      const played = SEATS.map((o) => s.log.filter((x) => x.seat === o).map((x) => x.card));
      const said = others.filter((o) => s.weis[o]?.length && !s.weis[o].every((w) => w.cards.every((c) => s.shown[c] === o)));
      const quiet = others.filter((o) => s.opt.weisen !== 'ohne' && s.weis[o]?.length === 0);
      const top = s.weisen ? bestWeis(s) : null;

      const attempt = (strict) => {
        const hands = SEATS.map(() => []);
        const held = new Map();
        const claims = {};
        for (const o of said) {
          // Gemeldet, aber nicht gezeigt: Der Sitz bekommt irgendeinen Weis derselben Art, der den Vergleich nicht gewonnen hätte.
          const taken = new Set();
          const could = (c) => !taken.has(c) && (played[o].includes(c) || (!!options.get(c)?.includes(o) && !held.has(c)));
          claims[o] = [];
          for (const w of s.weis[o]) {
            const sets = w.kind === 'vier'
              ? [...ORDER].filter((r) => quadPoints(r, s.opt) === w.points).map((r) => SUITS.map((x) => `${x}${r}.0`))
              : SUITS.flatMap((x) => Array.from({ length: 10 - w.n }, (_, i) => [...ORDER].slice(i, i + w.n).map((r) => `${x}${r}.0`)));
            const fits = sets.filter((cards) => cards.every(could) && (!top || compare({ ...w, cards }, top.meld, s.game, s.opt) <= 0));
            if (!fits.length) return null;
            const cards = fits[Math.floor(rng() * fits.length)];
            for (const c of cards) { if (!s.opt.doppelweis) taken.add(c); if (!played[o].includes(c)) held.set(c, o); }
            claims[o].push({ ...w, cards });
          }
        }
        for (const [c, o] of held) { if (hands[o].length >= room[o]) return null; hands[o].push(c); }
        const rest = kit.shuffle(pool.filter((c) => !held.has(c)), rng).sort((a, b) => options.get(a).length - options.get(b).length);
        // Karte unterbringen; ist alles voll, wird entlang einer Tauschkette Platz geschaffen.
        const place = (card, seen) => {
          const list = options.get(card);
          let free = 0;
          for (const o of list) free += room[o] - hands[o].length;
          if (free > 0) {
            let y = rng() * free;
            for (const o of list) { y -= room[o] - hands[o].length; if (y < 0) { hands[o].push(card); return true; } }
          }
          for (const o of list) {
            if (seen.includes(o)) continue;
            for (let k = 0; k < hands[o].length; k++) {
              const c = hands[o][k];
              if (held.has(c) || !options.get(c).some((q) => q !== o)) continue;
              hands[o].splice(k, 1); hands[o].push(card);
              if (place(c, seen.concat(o))) return true;
              hands[o].splice(hands[o].indexOf(card), 1); hands[o].splice(k, 0, c);
            }
          }
          return false;
        };
        if (!rest.every((c) => place(c, []))) return null;
        // Wer geschwiegen hat, hatte fast immer auch nichts zu weisen.
        return strict && quiet.some((o) => melds(hands[o].concat(played[o]), s.opt).length) ? null : { hands, claims };
      };
      let found = null;
      for (let i = 0; i < 40 && !found; i++) found = attempt(i < 16);
      if (!found) {
        // Kommt nicht vor, solange die Annahmen zur Wirklichkeit passen (siehe Tests).
        s.loose = true;
        const mixed2 = kit.shuffle(pool.filter((c) => s.shown[c] === undefined), rng);
        found = { claims: {}, hands: SEATS.map((o) => { const own = pool.filter((c) => s.shown[c] === o); return o === seat ? [] : own.concat(mixed2.splice(0, room[o] - own.length)); }) };
      }
      for (const o of others) {
        s.hands[o] = found.hands[o];
        if (found.claims[o]) s.weis[o] = found.claims[o];
        // Verdeckte Ansagen im Differenzler: so, wie sie zum gedachten Blatt passen
        if (s.guess[o] !== null && !s.opt.offen) s.guess[o] = Math.max(0, Math.min(157, expect(s.hands[o].concat(played[o]), s.game) + Math.round((rng() - 0.5) * 24)));
      }
      return s;
    },
  };
};
