/*
 * Go Fish. Lizenz: AGPL-3.0-only.
 *
 * Ablauf (state.phase):
 *   frage    → state.turn sucht eine Person (state.wen) und einen Wert (state.wert) aus, die Reihenfolge ist egal.
 *              Mit der Hausregel „bestimmte Karte“ kommt noch die Farbe dazu.
 *   gefragt  → die Frage steht im Raum (von selbst weiter)
 *   antwort  → die Karten wandern (state.gabe) oder es heißt „Geh fischen!“
 *   fischen  → state.turn tippt im Teich eine verdeckte Karte an
 *   gefischt → die geangelte Karte ist zu sehen, für alle nur, wenn es die gefragte ist
 *   vierling → vier gleiche liegen kurz offen in der Mitte, danach fragt state.folgt
 *   foul     → ein falscher Versuch hat den Zug gekostet
 *   end
 *
 * Was alle wissen, steht im Zustand: state.wer[karte] ist eine Bitmaske der Orte, an denen die Karte nach allen Fragen
 * und Antworten liegen kann (Bit 0 bis 5: Sitz, das nächste: Teich). state.min[sitz][wert]: so viele hat dort jemand
 * mindestens, denn wer fragt, hat selbst eine. state.wann[sitz][wert]: Nummer der letzten Frage dazu, für die Vergesslichen.
 */
export default (kit) => {
  const { rank, suit, show, hide, clone } = kit;
  const T = (de, en) => ({ de, en });
  const s = (i) => `{s${i}}`;
  const bit = (i) => 1 << i;
  const RANKS = kit.RANKS;
  const MANY = { 2: ['Zweien', 'twos'], 3: ['Dreien', 'threes'], 4: ['Vieren', 'fours'], 5: ['Fünfen', 'fives'], 6: ['Sechsen', 'sixes'], 7: ['Siebenen', 'sevens'], 8: ['Achten', 'eights'], 9: ['Neunen', 'nines'], T: ['Zehnen', 'tens'], J: ['Buben', 'jacks'], Q: ['Damen', 'queens'], K: ['Könige', 'kings'], A: ['Asse', 'aces'] };
  const LIMIT = 150;                         // Notbremse: so viele Fragen höchstens
  const PICK = 12;                           // so viele Karten schwimmen beim Angeln zur Auswahl
  const many = (r) => T(...MANY[r]);
  const one = (r) => T(kit.RANK_NAMES[r].de, kit.RANK_NAMES[r].en);
  const worth = (r) => (r === 'A' ? 1 : 'JQK'.includes(r) ? 10 : r === 'T' ? 10 : Number(r));

  /* ---------------------------------------------------------------- */
  /* Kleine Helfer                                                     */
  /* ---------------------------------------------------------------- */
  const size = (state) => state.hands.length;
  const POND = (state) => bit(size(state));
  const count = (hand, r) => hand.filter((c) => rank(c) === r).length;
  const ranksOf = (hand) => RANKS.filter((r) => count(hand, r));
  const sorted = (hand) => hand.slice().sort((a, b) => RANKS.indexOf(rank(a)) - RANKS.indexOf(rank(b)) || (a < b ? -1 : 1));
  const askable = (state, seat) => state.hands.map((_, i) => i).filter((i) => i !== seat && state.hands[i].length);
  const nextWith = (state, from) => { const n = size(state); for (let k = 0; k < n; k++) { const i = (from + k) % n; if (state.hands[i].length) return i; } return null; };
  const full = (state, hand) => ranksOf(hand).find((r) => count(hand, r) >= state.regeln.satz);
  const lack = (state, seat, r) => kit.SUITS.map((x) => `${x}${r}.0`).filter((c) => !state.hands[seat].includes(c) && state.wer[c]);
  const cardsText = (n) => T(n === 1 ? '1 Karte' : `${n} Karten`, n === 1 ? '1 card' : `${n} cards`);
  const pairs = (state) => state.regeln.satz === 2;
  const setText = (state, n) => (pairs(state) ? T(n === 1 ? '1 Paar' : `${n} Paare`, n === 1 ? '1 pair' : `${n} pairs`) : T(n === 1 ? '1 Vierling' : `${n} Vierlinge`, n === 1 ? '1 book' : `${n} books`));

  /* ---------------------------------------------------------------- */
  /* Was alle wissen                                                   */
  /* ---------------------------------------------------------------- */
  /** seat zieht card aus dem Teich. open: Alle haben sie gesehen. */
  function learnDraw(state, seat, card, open) {
    const all = POND(state); for (const c in state.wer) { if (state.wer[c] & all && !open) state.wer[c] |= bit(seat); if (!state.stock.length) state.wer[c] &= ~all; }
    if (open) { state.wer[card] = bit(seat); state.min[seat][rank(card)] = Math.min(4, state.min[seat][rank(card)] + 1); }
  }
  function learnAsk(state) { const { by, r, card } = state.frage; state.min[by][r] = Math.max(1, state.min[by][r]); state.wann[by][r] = state.fragen; if (card) state.wer[card] &= ~bit(by); }
  function learnAnswer(state, cards) {
    const { by, to, r, card } = state.frage; const all = !card && !(state.regeln.frage === 'eine' && cards.length);
    if (card) state.wer[card] &= ~bit(to); else if (all) for (const x of kit.SUITS) if (state.wer[`${x}${r}.0`]) state.wer[`${x}${r}.0`] &= ~bit(to);
    for (const c of cards) state.wer[c] = bit(by); state.min[by][r] = Math.min(4, state.min[by][r] + cards.length); state.min[to][r] = all ? 0 : Math.max(0, state.min[to][r] - cards.length); state.wann[to][r] = state.fragen;
  }
  /** Wo kann die Karte aus Sicht von viewer liegen? Sein eigenes Blatt kennt er. */
  const mask = (state, viewer, card) => { const m = state.wer[card]; return !m || viewer < 0 ? m : state.hands[viewer].includes(card) || state.neu?.seat === viewer && state.neu.card === card ? bit(viewer) : m & ~bit(viewer); };
  /** Werte aus der eigenen Hand, bei denen feststeht, wer eine Karte davon hat: [{ r, who }] */
  function known(state, seat) {
    const out = []; for (const r of ranksOf(state.hands[seat])) for (const i of askable(state, seat)) if (state.min[i][r] > 0 || lack(state, seat, r).some((c) => mask(state, seat, c) === bit(i))) out.push({ r, who: i });
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                            */
  /* ---------------------------------------------------------------- */
  function draw(state, seat) { const card = state.stock.pop(); learnDraw(state, seat, card, false); return card; }

  /** Als Nächstes fragt seat. Vorher wird aufgefüllt, abgelegt und nachgesehen, ob Schluss ist. */
  function next(state, seat, ctx) {
    Object.assign(state, { frage: null, gabe: null, neu: null, wen: null, wert: null }); const { leer, ende, start } = state.regeln;
    for (let i = 0; i < size(state); i++) { const r = full(state, state.hands[i]); if (r) { layDown(state, i, r, seat, ctx); return; } }
    const empty = state.hands.map((_, i) => i).filter((i) => !state.hands[i].length);
    if (ende === 'erster' && empty.length) { finish(state, 'erster'); return; } if (ende === 'teich' && !state.stock.length) { finish(state, 'teich'); return; }
    if (leer !== 'raus' && state.stock.length && empty.length) {
      for (const i of empty) { const n = Math.min(leer === 'neu' ? start : 1, state.stock.length); for (let k = 0; k < n; k++) state.hands[i].push(draw(state, i)); if (n) ctx.emit({ type: 'bonus', seat: i, sound: 'draw', text: T(`+${cardsText(n).de}`, `+${cardsText(n).en}`) }); }
      if (state.hands.some((h) => full(state, h))) { next(state, seat, ctx); return; }
    }
    const who = nextWith(state, seat); if (who === null || !askable(state, who).length) { finish(state, 'alle'); return; } if (state.fragen >= LIMIT) { share(state); finish(state, 'bremse'); return; }
    state.phase = 'frage'; if (who !== state.turn) state.eimer = 0; state.turn = who; const people = askable(state, who); if (people.length === 1) [state.wen] = people;      // zu zweit ist klar, wen man fragt
  }
  /** Notbremse: Was noch offen ist, bekommt, wer die meisten Karten davon hat. Bei Gleichstand niemand. */
  function share(state) {
    if (pairs(state)) return; for (const r of RANKS) { const n = state.hands.map((h) => count(h, r)); const best = Math.max(...n); if (!best || n.filter((x) => x === best).length > 1) continue; const i = n.indexOf(best); state.abgelegt[i].push(state.hands[i].find((c) => rank(c) === r)); state.hands = state.hands.map((h) => h.filter((c) => rank(c) !== r)); }
  }
  function finish(state, why) { state.phase = 'end'; state.turn = null; state.grund = why; }

  function layDown(state, seat, r, then, ctx) {
    const cards = state.hands[seat].filter((c) => rank(c) === r).slice(0, state.regeln.satz); state.hands[seat] = state.hands[seat].filter((c) => !cards.includes(c)); state.satz = { seat, r, cards }; state.folgt = then; state.phase = 'vierling';
    for (const c of cards) state.wer[c] = 0; for (let i = 0; i < size(state); i++) state.min[i][r] = i === seat ? Math.max(0, state.min[i][r] - cards.length) : state.min[i][r];
    ctx.emit({ type: 'say', seat, sound: 'done', text: pairs(state) ? T('Ein Paar!', 'A pair!') : T('Vier gleiche!', 'Four of a kind!') }); ctx.emit({ type: 'bonus', seat, sound: 'meld', text: many(r) });
  }

  /** Person und Wert stehen fest. Im Spiel um einzelne Karten fehlt vielleicht noch die Farbe. */
  function tryAsk(state, seat, ctx) {
    if (state.wen === null || state.wert === null) return; let card = null; if (state.regeln.frage === 'karte') { const list = lack(state, seat, state.wert); if (list.length > 1) return; [card] = list; } ask(state, seat, card, ctx);
  }
  function ask(state, seat, card, ctx) {
    const to = state.wen; const r = state.wert; state.frage = { by: seat, to, r, card }; state.fragen++; state.phase = 'gefragt'; learnAsk(state); const what = card ? kit.cardName(card) : null; const m = many(r);
    ctx.emit({ type: 'say', seat, sound: 'bid', text: card ? T(`Hast du ${what.de}?`, `Got the ${what.en}?`) : T(`Hast du ${m.de}?`, `Got any ${m.en}?`) });
  }
  function answer(state, ctx) {
    const { by, to, r, card } = state.frage; const have = state.hands[to].filter((c) => (card ? c === card : rank(c) === r)); const cards = state.regeln.frage === 'eine' ? have.slice(0, 1) : have; learnAnswer(state, cards);
    state.hands[to] = state.hands[to].filter((c) => !cards.includes(c)); state.gabe = cards; state.phase = 'antwort'; const row = state.serie; state.serie = { by, n: cards.length ? (row?.by === by ? row.n : 0) + 1 : 0 }; if (cards.length > 2) state.brocken = (state.brocken || 0) | 1 << by; if (state.serie.n === 5) state.spuer[by] = true;
    if (cards.length) { ctx.emit({ type: 'say', seat: to, sound: 'take', text: ctx.rng.pick([T('Hier, bitte!', 'Here you go!'), T('Na gut!', 'Oh, all right!'), T('Erwischt!', 'You got me!')]) }); ctx.emit({ type: 'bonus', seat: by, sound: 'truth', text: `+${cards.length}` }); } else ctx.emit({ type: 'say', seat: to, sound: 'pass', text: state.stock.length ? T('Geh fischen!', 'Go fish!') : T('Leider nein!', 'Sorry, no!') });
  }
  function afterAnswer(state, ctx) {
    const { by } = state.frage; if (state.gabe.length) { state.hands[by].push(...state.gabe); next(state, state.regeln.weiter ? by : (by + 1) % size(state), ctx); return; }
    if (!state.stock.length) { next(state, following(state), ctx); return; } if (state.regeln.angeln && state.stock.length > 1) { state.phase = 'fischen'; return; } fish(state, null, ctx);
  }
  const following = (state) => (state.regeln.danach === 'gefragt' ? state.frage.to : (state.frage.by + 1) % size(state));
  const lucky = (state, c) => (state.frage.card ? c === state.frage.card : rank(c) === state.frage.r);
  /** Die geangelte Karte. k: welche der gezeigten angetippt wurde, sie sind ohnehin gemischt. */
  function fish(state, k, ctx) {
    const { by } = state.frage; const n = state.stock.length; const at = n - 1 - (k ?? 0); const [card] = state.stock.splice(at, 1); const hit = lucky(state, card); learnDraw(state, by, card, hit); state.neu = { seat: by, card, hit, platz: k }; state.phase = 'gefischt';
    ctx.emit({ type: 'flip' }); if (hit) { state.glueck[by] = true; ctx.emit({ type: 'say', seat: by, sound: 'announce', text: T('Geangelt!', 'Caught one!') }); ctx.emit({ type: 'bonus', seat: by, text: T('Petri Heil!', 'What a catch!') }); }
  }
  function afterFish(state, ctx) { const { seat, card, hit } = state.neu; state.hands[seat].push(card); next(state, hit && state.regeln.glueck ? seat : following(state), ctx); }

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  const what = (f) => (f.card ? kit.cardName(f.card) : many(f.r));
  function prompt(state, seat) {
    const { phase, turn, frage, wen, wert, neu, satz } = state; const me = turn === seat;
    if (phase === 'end') return T('Runde beendet', 'Round over'); if (phase === 'start') return pairs(state) ? T('Wer schon ein Paar hat, legt es ab', 'Anyone who already has a pair lays it down') : T('Wer schon vier gleiche hat, legt sie ab', 'Anyone who already has four of a kind lays them down');
    if (phase === 'foul') return me ? T('Foul! Dein Zug ist vorbei', 'Foul! Your turn is over') : T(`Foul! Der Zug von ${s(turn)} ist vorbei`, `Foul! The turn of ${s(turn)} is over`);
    if (phase === 'vierling') { const m = many(satz.r); if (pairs(state)) return satz.seat === seat ? T(`Ein Paar ${m.de} für dich!`, `A pair of ${m.en} for you!`) : T(`${s(satz.seat)} legt ein Paar ${m.de} ab`, `${s(satz.seat)} lays down a pair of ${m.en}`); return satz.seat === seat ? T(`Alle vier ${m.de} gehören dir!`, `All four ${m.en} are yours!`) : T(`${s(satz.seat)} hat alle vier ${m.de}`, `${s(satz.seat)} has all four ${m.en}`); }
    if (phase === 'frage') {
      if (!me) return T(`${s(turn)} überlegt sich eine Frage`, `${s(turn)} is thinking of a question`);
      if (wen === null) return wert === null ? T('Du bist dran: Wen fragst du?', 'Your turn: who do you ask?') : T(`Wen fragst du nach ${many(wert).de}?`, `Who do you ask for ${many(wert).en}?`);
      return wert === null ? T(`Wonach fragst du ${s(wen)}?`, `What do you ask ${s(wen)} for?`) : T('Welche Karte soll es sein?', 'Which card shall it be?');
    }
    const { by, to } = frage; const x = what(frage);
    if (phase === 'gefragt') return by === seat ? T(`Du fragst ${s(to)} nach ${x.de}`, `You ask ${s(to)} for ${x.en}`) : to === seat ? T(`${s(by)} fragt dich nach ${x.de}`, `${s(by)} asks you for ${x.en}`) : T(`${s(by)} fragt ${s(to)} nach ${x.de}`, `${s(by)} asks ${s(to)} for ${x.en}`);
    if (phase === 'antwort') {
      const k = cardsText(state.gabe.length); if (state.gabe.length) return by === seat ? T(`Super! ${s(to)} gibt dir ${k.de}`, `Great! ${s(to)} gives you ${k.en}`) : to === seat ? T(`Du gibst ${s(by)} ${k.de}`, `You give ${s(by)} ${k.en}`) : T(`${s(to)} gibt ${s(by)} ${k.de}`, `${s(to)} gives ${s(by)} ${k.en}`);
      if (frage.card) return to === seat ? T(`Du hast ${x.de} nicht`, `You do not have the ${x.en}`) : T(`${s(to)} hat ${x.de} nicht`, `${s(to)} does not have the ${x.en}`);
      return to === seat ? T(`Du hast keine ${x.de}`, `You have no ${x.en}`) : T(`${s(to)} hat keine ${x.de}`, `${s(to)} has no ${x.en}`);
    }
    if (phase === 'fischen') return me ? T('Geh fischen: Tipp eine Karte im Teich an', 'Go fish: tap a card in the pond') : T(`${s(turn)} geht fischen`, `${s(turn)} goes fishing`);
    const o = one(rank(neu.card)); if (neu.seat === seat) return neu.hit ? T(`Glück gehabt: Genau das wolltest du!`, 'Lucky you: just what you wanted!') : T(`Du hast ${kit.cardName(neu.card).de} geangelt`, `You caught the ${kit.cardName(neu.card).en}`); return neu.hit ? T(`${s(neu.seat)} angelt ${o.de}, genau wie gefragt!`, `${s(neu.seat)} catches the ${o.en} just asked for!`) : T(`${s(neu.seat)} angelt eine Karte`, `${s(neu.seat)} catches a card`);
  }

  function tip(state, seat) {
    const { phase, turn, wen, wert, regeln } = state; if (seat < 0) return null; const set = pairs(state) ? T('zwei gleiche', 'two of a kind') : T('vier gleiche', 'four of a kind');
    if (phase === 'gefischt' && state.neu.seat === seat && state.neu.hit && regeln.glueck) return T('Wer die gefragte Karte angelt, darf gleich noch einmal fragen.', 'If you catch the card you asked for, you may ask again.');
    if (phase !== 'frage' || turn !== seat) return null; const sure = known(state, seat);
    if (wert !== null && wen !== null) return T('Tipp die Farbe an, die dir fehlt.', 'Tap the suit you are missing.');
    if (wen !== null) { const k = sure.find((x) => x.who === wen); if (k) return T(`${s(wen)} hat ${many(k.r).de}. Das hast du vorhin gehört.`, `${s(wen)} has ${many(k.r).en}. You heard that earlier.`); return T(`Du darfst nur nach etwas fragen, das du selbst hast. Ziel sind ${set.de}.`, `You may only ask for something you hold yourself. The goal is ${set.en}.`); }
    if (sure.length) { const k = wert ? sure.find((x) => x.r === wert) : sure[0]; if (k) return T(`Weißt du noch? ${s(k.who)} hat ${many(k.r).de}.`, `Remember? ${s(k.who)} has ${many(k.r).en}.`); }
    return T('Hör gut zu: Wer nach etwas fragt, hat selbst eine Karte davon.', 'Listen closely: whoever asks for something holds one of those cards.');
  }

  /* ---------------------------------------------------------------- */
  function view(state, seat) {
    const { phase, turn, stock, frage, neu, satz, gabe } = state; const n = size(state); const zones = []; const me = turn === seat; const forWhom = (i) => (i === seat ? T('Für dich', 'For you') : T(`Für ${s(i)}`, `For ${s(i)}`));
    state.hands.forEach((h, i) => zones.push({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? sorted(h).map((c) => show(c)) : hide(h.length, `h${i}-`) }));
    if (n > 2) state.abgelegt.forEach((l, i) => { if (l.length && i !== seat) zones.push({ id: `fang${i}`, kind: 'row', owner: i, label: pairs(state) ? T('Paare', 'Pairs') : T('Vierlinge', 'Books'), cards: l.slice(-6).map((c) => show(c)) }); });
    const drawn = phase === 'gefischt'; const sees = drawn && (neu.seat === seat || neu.hit);
    if (phase === 'fischen' && me || (drawn && neu.seat === seat && neu.platz !== null)) {
      const swim = Math.min(PICK, stock.length + (drawn ? 1 : 0)); zones.push({ id: 'angel', kind: 'grid', slots: swim, label: T('Der Teich', 'The pond'), cards: Array.from({ length: swim }, (_, k) => (drawn && k === neu.platz ? show(neu.card, { slot: k }) : { id: `?teich${k}`, face: null, slot: k, ...(drawn ? { dim: true } : {}) })) });
    } else {
      if (drawn) zones.push({ id: 'gefischt', kind: 'row', label: forWhom(neu.seat), cards: [sees ? show(neu.card, { from: 'teich' }) : { id: '?fang', face: null, from: 'teich' }] });
      if (phase === 'antwort' && gabe.length) zones.push({ id: 'gabe', kind: 'row', label: forWhom(frage.by), cards: gabe.map((c) => show(c, { by: frage.to })) });
      if (phase === 'vierling') zones.push({ id: 'satz', kind: 'row', label: pairs(state) ? T('Ein Paar!', 'A pair!') : T('Vier gleiche!', 'Four of a kind!'), cards: satz.cards.map((c) => show(c, { by: satz.seat })) });
      if (stock.length) zones.push({ id: 'teich', kind: 'stack', label: T('Teich', 'Pond'), cards: hide(Math.min(3, stock.length), 'stock'), count: stock.length });
    }
    const seats = state.hands.map((h, i) => {
      const k = state.abgelegt[i].length; const badges = []; if (k) badges.push({ text: setText(state, k), tone: 'gold' }); if (phase === 'foul' && i === turn) badges.push({ text: T('Zug vorbei', 'turn over'), tone: 'red' });
      if (!h.length && phase !== 'end' && (!stock.length || state.regeln.leer === 'raus') && satz?.seat !== i) badges.push({ text: T('fertig', 'done'), tone: 'muted' }); return { cards: h.length, badges };
    });
    const facts = [{ label: T('Im Teich', 'In the pond'), value: stock.length ? cardsText(stock.length) : T('nichts mehr', 'nothing left') }];
    if (seat >= 0 && phase === 'frage') {
      const all = known(state, seat); const from = me && state.wen !== null && n > 2 ? state.wen : null; const sure = from === null ? all : all.filter((x) => x.who === from); const some = sure.slice(0, from === null ? 2 : 4); const rest = sure.length > some.length ? ` +${sure.length - some.length}` : '';
      const text = (l) => (from === null ? some.map((x) => `${one(x.r)[l]} ${s(x.who)}`).join(' · ') : some.map((x) => one(x.r)[l]).join(', ')) + rest; if (sure.length) facts.push({ label: from === null ? T('Merkzettel', 'Notes') : T(`${s(from)} hat`, `${s(from)} has`), value: T(text('de'), text('en')), assist: true });
    }
    if (LIMIT - state.fragen <= 10 && phase !== 'end') facts.push({ label: T('Fragen übrig', 'Questions left'), value: String(LIMIT - state.fragen) });
    const busy = { frage: [turn], foul: [turn], gefragt: [frage?.by, frage?.to], antwort: [frage?.by, frage?.to], fischen: [turn], gefischt: [neu?.seat], vierling: [satz?.seat] }[phase]; const out = seat >= 0 && !state.hands[seat].length && (!stock.length || state.regeln.leer === 'raus') && phase !== 'end' && !busy?.includes(seat);
    return { phase, prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, counts: true, ...(out ? { idle: true } : n > 3 && seat >= 0 && busy && !busy.includes(seat) ? { idle: 'turn' } : {}) };
  }

  const rankButton = (r) => ({ id: `wert:${r}`, label: one(r), tone: 'gold', order: RANKS.indexOf(r), pace: 1.3, group: T('Wonach fragst du?', 'What do you ask for?') });

  return {
    known, mask, ranksOf, count, lack, POND, many,

    setup(ctx) {
      const o = ctx.options; const n = ctx.players; const deck = kit.buildDeck({ suits: kit.SUITS, ranks: o.blatt === 32 ? RANKS.slice(5) : RANKS, copies: 1, jokers: 0 }); const cards = kit.shuffle(deck, ctx.rng);
      const start = Math.min(o.start || (n < 4 ? 7 : 5), Math.floor((deck.length - 2) / n)); const hands = Array.from({ length: n }, () => []); cards.slice(0, start * n).forEach((c, i) => hands[(ctx.dealer + 1 + i) % n].push(c)); ctx.emit({ type: 'deal' });
      const state = {
        hands, stock: cards.slice(start * n), phase: 'frage', turn: (ctx.dealer + 1) % n, wen: null, wert: null, frage: null, gabe: null, neu: null, satz: null, folgt: null, fragen: 0, grund: null, abgelegt: hands.map(() => []), serie: null, spuer: hands.map(() => false), glueck: hands.map(() => false),
        wer: Object.fromEntries(deck.map((c) => [c, bit(n + 1) - 1])), min: hands.map(() => Object.fromEntries(RANKS.map((r) => [r, 0]))), wann: hands.map(() => Object.fromEntries(RANKS.map((r) => [r, -99]))), zahl: deck.length,
        regeln: { satz: o.sammeln === 'paar' ? 2 : 4, frage: o.frage, weiter: !!o.weiter, glueck: !!o.glueck, danach: o.danach, leer: o.leer, ende: o.ende, angeln: !!o.angeln, start, wertung: o.wertung },
      };
      if (n === 2) state.wen = 1 - state.turn; if (state.hands.some((h) => full(state, h))) { state.phase = 'start'; state.folgt = state.turn; } return state;
    },

    turn: (state) => (['frage', 'fischen'].includes(state.phase) ? state.turn : null),
    auto(state) { const w = { start: ['los', 1200], gefragt: ['antwort', 1100], antwort: ['weiter', state.gabe?.length ? 1300 : 1200], gefischt: ['gefischt', state.neu?.hit ? 1700 : 1300], vierling: ['ablegen', pairs(state) ? 1200 : 1700], foul: ['foul', 2600] }[state.phase]; return w ? { id: w[0], delay: w[1] } : null; },

    /* Erst die Person, dann der Wert. Wer zuerst eine eigene Karte antippt, sucht danach die Person aus. */
    legal(state, seat) {
      if (seat !== state.turn) return []; const { phase, wen, wert } = state; if (phase === 'fischen') return Array.from({ length: Math.min(PICK, state.stock.length) }, (_, k) => ({ id: `angel:${k}`, card: `?teich${k}`, title: T(`Karte ${k + 1}`, `Card ${k + 1}`), tap: 'one', pace: 1.1 })); if (phase !== 'frage') return [];
      const out = []; const people = askable(state, seat); const hand = sorted(state.hands[seat]);
      if (people.length > 1 && wen === null) for (const i of people) out.push({ id: `wen:${i}`, label: s(i), tone: 'blue', pace: 1.2 });
      if (wen === null || wert === null) for (const c of hand) out.push({ id: `karte:${c}`, card: c, selected: wert === rank(c) });      // fehlt nur noch die Farbe, führt „Zurück“ zur Auswahl
      if (wen !== null && wert === null) for (const r of ranksOf(hand)) out.push(rankButton(r));
      if (wen !== null && wert !== null) for (const c of lack(state, seat, wert)) out.push({ id: `farbe:${suit(c)}`, label: kit.SUIT_NAMES[suit(c)], icon: suit(c), group: T(`${one(wert).de} in welcher Farbe?`, `${one(wert).en} of which suit?`) });
      if (wen !== null && (people.length > 1 || wert !== null)) out.push({ id: 'zurueck', label: wert === null ? T('Jemand anderes', 'Somebody else') : T('Zurück', 'Back'), tone: 'muted', quiet: true });
      return out;
    },

    /* Ohne Spielhilfe stehen auch Werte da, die man selbst nicht hat. */
    tempting(state, seat) {
      if (seat !== state.turn || state.phase !== 'frage' || state.wen === null || state.wert !== null) return []; const have = ranksOf(state.hands[seat]); const open = new Set(Object.keys(state.wer).filter((c) => state.wer[c]).map(rank));
      return RANKS.filter((r) => open.has(r) && !have.includes(r)).map((r) => ({ ...rankButton(r), why: T(`Du hast keine ${many(r).de}, danach darfst du nicht fragen`, `You have no ${many(r).en}, so you may not ask for them`) }));
    },
    foul(state, seat, ctx) { if (state.turn !== seat || state.phase !== 'frage') return; state.phase = 'foul'; ctx.emit({ type: 'sound', name: 'bust' }); },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');
      if (verb === 'wen') { state.wen = Number(arg); tryAsk(state, seat, ctx); } else if (verb === 'zurueck') { state.wen = askable(state, seat).length > 1 ? null : state.wen; state.wert = null; } else if (verb === 'karte') { const r = arg[1]; state.wert = state.wert === r ? null : r; tryAsk(state, seat, ctx); } else if (verb === 'wert') { state.wert = arg; tryAsk(state, seat, ctx); } else if (verb === 'farbe') ask(state, seat, `${arg}${state.wert}.0`, ctx);
      else if (verb === 'los') next(state, state.folgt, ctx); else if (verb === 'antwort') answer(state, ctx); else if (verb === 'weiter') afterAnswer(state, ctx); else if (verb === 'angel') fish(state, Number(arg), ctx); else if (verb === 'gefischt') afterFish(state, ctx);
      else if (verb === 'ablegen') { const { seat: i, cards } = state.satz; state.abgelegt[i].push(cards[0]); if (i === state.turn) { state.eimer = (state.eimer || 0) + 1; if (state.eimer > 2) state.lauf = (state.lauf || 0) | 1 << i; } state.satz = null; next(state, state.folgt, ctx); } else if (verb === 'foul') next(state, (state.turn + 1) % size(state), ctx);
    },

    result(state) {
      if (state.phase !== 'end') return null; const n = size(state); const value = state.regeln.wertung === 'wert'; const sets = state.abgelegt.map((l) => l.length); const points = value ? state.abgelegt.map((l) => kit.sum(l, (c) => worth(rank(c)))) : sets.slice(); const best = Math.max(...points); const seats = points.map((_, i) => i); const winners = seats.filter((i) => points[i] === best);
      const names = (w) => (winners.length < 2 ? s(winners[0]) : `${winners.slice(0, -1).map(s).join(', ')} ${w} ${s(winners.at(-1))}`); const kind = pairs(state) ? T('Paare', 'pairs') : T('Vierlinge', 'books');
      const title = winners.length > 1 ? T(`Gleichstand: ${names('und')}`, `A tie: ${names('and')}`) : value ? T(`Die meisten Punkte: ${names('')}`, `Most points: ${names('')}`) : T(`Die meisten ${kind.de}: ${names('')}`, `Most ${kind.en}: ${names('')}`); const notes = [];
      const list = (i) => (sets[i] > 6 ? '' : state.abgelegt[i].map((c) => rank(c)).sort((a, b) => RANKS.indexOf(a) - RANKS.indexOf(b))); const text = (i, l) => (sets[i] && sets[i] <= 6 ? ` (${list(i).map((r) => (r === 'T' ? '10' : one(r)[l])).join(', ')})` : '');
      if (value) notes.push(T('Jeder Satz zählt seinen Wert: Ass 1, Bildkarten 10, sonst die Zahl auf der Karte.', 'Every set counts its rank: ace 1, picture cards 10, otherwise the number on the card.')); else notes.push(pairs(state) ? T('Jedes Paar bringt einen Punkt.', 'Every pair is worth one point.') : T('Jeder Vierling bringt einen Punkt.', 'Every book is worth one point.'));
      if (state.grund === 'erster') notes.push(T('Schluss ist, sobald jemand keine Karten mehr hat.', 'The round ends as soon as somebody has no cards left.')); else if (state.grund === 'teich') notes.push(T('Der Teich ist leer, damit ist Schluss.', 'The pond is empty, so the round is over.')); else if (state.grund === 'bremse') notes.push(T(`Nach ${LIMIT} Fragen ist Schluss.${pairs(state) ? '' : ' Was noch offen war, bekommt, wer die meisten Karten davon hat.'}`, `The round ends after ${LIMIT} questions.${pairs(state) ? '' : ' Open ranks go to whoever holds most of their cards.'}`));
      const feats = seats.map((i) => [state.glueck[i] && 'angler', state.spuer[i] && 'spuernase', n > 2 && !pairs(state) && sets[i] * 8 >= state.zahl && 'fang', !pairs(state) && state.brocken >> i & 1 && 'brocken', !pairs(state) && state.lauf >> i & 1 && 'netz'].filter(Boolean)); const order = seats.slice().sort((a, b) => points[b] - points[a] || a - b);
      return { points, winners, title, notes, lines: order.map((i) => ({ label: s(i), value: T(`${value ? `${points[i]} Punkte` : sets[i]}${text(i, 'de')}`, `${value ? `${points[i]} points` : sets[i]}${text(i, 'en')}`) })), ...(feats.some((f) => f.length) ? { feats } : {}) };
    },

    view,

    /* Zwei verdeckte Karten tauschen den Platz, solange beide dort liegen können und jeder behält, was er durch Fragen verraten hat. */
    determinize(state, seat, rng) {
      const x = clone(state); const n = size(x); const { satz } = x.regeln; const loose = !['frage', 'fischen'].includes(x.phase); if (seat !== x.turn) { if (x.phase === 'frage') x.wert = null; if (x.phase === 'frage' && askable(x, x.turn).length > 1) x.wen = null; } const spots = [];
      x.hands.forEach((h, i) => { if (i !== seat) h.forEach((c, k) => spots.push([h, k, i])); }); x.stock.forEach((c, k) => spots.push([x.stock, k, n])); if (x.neu && !x.neu.hit && x.neu.seat !== seat) spots.push([x.neu, 'card', x.neu.seat, true]);
      const have = x.hands.map((h) => Object.fromEntries(RANKS.map((r) => [r, count(h, r)]))); const m = Object.fromEntries(Object.keys(x.wer).map((c) => [c, mask(state, seat, c)]));
      const fits = ([, , i, fang], out, into) => i === n || (fang ? !lucky(x, into) : rank(out) === rank(into) || (have[i][rank(out)] > x.min[i][rank(out)] && (loose || have[i][rank(into)] < satz - 1)));
      const move = ([, , i, fang], out, into) => { if (i < n && !fang) { have[i][rank(out)]--; have[i][rank(into)]++; } };
      for (let t = spots.length > 1 ? spots.length * 12 : 0; t > 0; t--) {
        const a = spots[Math.floor(rng() * spots.length)]; const b = spots[Math.floor(rng() * spots.length)]; if (a === b) continue; const p = a[0][a[1]]; const q = b[0][b[1]];
        if (a[2] !== b[2] || a[3] !== b[3]) { if (!(m[p] & bit(b[2])) || !(m[q] & bit(a[2])) || !fits(a, p, q) || !fits(b, q, p)) continue; move(a, p, q); move(b, q, p); }
        a[0][a[1]] = q; b[0][b[1]] = p;
      }
      return x;
    },

    explain(state, seat, id) {
      const [verb, arg] = id.split(':'); const sure = known(state, seat);
      if (verb === 'zurueck') return T('dort ist gerade nichts zu holen', 'there is nothing to get there right now');
      if (verb === 'angel') return T('im Teich ist jede Karte gleich gut', 'any card in the pond is as good as another');
      if (verb === 'wen') { const i = Number(arg); const k = sure.find((x) => x.who === i); if (k) return T(`dort gibt es ${many(k.r).de}`, `there are ${many(k.r).en} over there`); return state.hands[i].length === Math.max(...askable(state, seat).map((j) => state.hands[j].length)) ? T('dort sind die meisten Karten', 'that is where the most cards are') : T('dort könnte etwas zu holen sein', 'there may be something to get'); }
      const r = verb === 'karte' ? arg[1] : verb === 'wert' ? arg : state.wert; if (sure.some((x) => x.r === r && x.who === state.wen)) return T(`${s(state.wen)} hat bestimmt eine davon`, `${s(state.wen)} surely has one of these`); const k = count(state.hands[seat], r); return k === 3 ? T('da fehlt dir nur noch eine', 'you only need one more') : k === 2 ? T('davon hast du schon zwei', 'you already have two of them') : T('einen Versuch ist es wert', 'it is worth a try');
    },
  };
};
