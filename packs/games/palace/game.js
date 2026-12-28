/*
 * Palace (Karma). Erst die Hand, dann die drei offenen Karten, zuletzt die drei verdeckten, die niemand kennt.
 *
 * state.phase:  tausch  → alle tauschen gleichzeitig Handkarten gegen ihre offenen
 *               spiel   → state.turn legt, dreht eine verdeckte Karte um oder nimmt den Stapel
 *               probe   → eine blind umgedrehte Karte liegt für alle sichtbar da (automatisch)
 *               einwurf → fragt nennt die Sitze, die den Vierling außer der Reihe voll machen könnten
 *               wahl    → wer ein Ass gelegt hat, bestimmt den Nächsten (Hausregel)
 *               brennt  → der Stapel wird abgeräumt (automatisch)
 *               ende
 * offen und zu haben je Sitz feste Plätze, null heißt leer. pile ist der Ablagestapel, known = { Karte: Sitz } sind Handkarten, die alle gesehen haben.
 */
export default (kit) => {
  const { show, hide } = kit;
  const ORDER = '23456789TJQKA';
  const WORDS = {
    2: ['Zwei', 'Zweien', 'two', 'twos'], 3: ['Drei', 'Dreien', 'three', 'threes'], 4: ['Vier', 'Vieren', 'four', 'fours'], 5: ['Fünf', 'Fünfen', 'five', 'fives'],
    6: ['Sechs', 'Sechsen', 'six', 'sixes'], 7: ['Sieben', 'Siebenen', 'seven', 'sevens'], 8: ['Acht', 'Achten', 'eight', 'eights'], 9: ['Neun', 'Neunen', 'nine', 'nines'],
    T: ['Zehn', 'Zehnen', 'ten', 'tens'], J: ['Bube', 'Buben', 'jack', 'jacks'], Q: ['Dame', 'Damen', 'queen', 'queens'], K: ['König', 'Könige', 'king', 'kings'], A: ['Ass', 'Asse', 'ace', 'aces'], X: ['Joker', 'Joker', 'joker', 'jokers'],
  };
  const COUNT = { de: ['', 'ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht'], en: ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'] };
  const up = (t) => t[0].toUpperCase() + t.slice(1);
  /** „Zwei Könige“, „Ein König“, „Eine Drei“ */
  const many = (n, r) => (n === 1 ? { de: `${'JKAX'.includes(r) ? 'Ein' : 'Eine'} ${WORDS[r][0]}`, en: `${'8A'.includes(r) ? 'An' : 'A'} ${WORDS[r][2]}` } : { de: `${up(COUNT.de[n])} ${WORDS[r][1]}`, en: `${up(COUNT.en[n])} ${WORDS[r][3]}` });
  const wert = (c) => (c[0] === 'X' ? 'X' : c[1]);
  const s = (i) => `{s${i}}`;

  /* ------------------------------------------------------ Was welche Karte tut */
  const height = (o, r) => (r === 'X' ? 14 : r === 'A' && o.ass === 'niedrig' ? -1 : ORDER.indexOf(r));
  const burns = (o, r) => (r === 'T' && o.zehn === 'raeumt') || (r === 'X' && o.joker === 'raeumt');
  const clear = (o, r) => r === o.unsichtbar || (r === 'X' && o.joker === 'unsichtbar');
  /** Darf auf jede Karte gelegt werden. */
  const special = (o, r) => r === 'X' || (r === '2' && o.zwei === 'alles') || burns(o, r) || clear(o, r);

  /** Was gerade zu schlagen ist: null (alles erlaubt), { r }, { r, low } oder { r: 'X', joker }. Unsichtbare Karten zählen nicht. */
  function need({ o, pile }) {
    for (let i = pile.length - 1; i >= 0; i--) { const r = wert(pile[i]); if (clear(o, r)) continue; if (r === '2' && o.zwei === 'alles') return null; if (r === 'X') return { r, joker: true, at: i }; return { r, low: r === o.tiefer, at: i }; }
    return null;
  }
  function fits(state, r) {
    const { o } = state; const n = need(state); if (!n) return true; if (n.joker) return r === 'X'; if (special(o, r)) return true;
    const a = height(o, r); const b = height(o, n.r); return n.low ? a < b || (a === b && o.gleich) : a > b || (a === b && o.gleich);
  }

  /* ------------------------------------------------------------ Sitze */
  const seats = (state) => state.hands.map((_, i) => i);
  const count = (state, i) => state.hands[i].length + state.offen[i].filter(Boolean).length + state.zu[i].filter(Boolean).length;
  const inside = (state) => seats(state).filter((i) => count(state, i) > 0);
  const stage = (state, i) => (state.hands[i].length ? 'hand' : state.offen[i].some(Boolean) ? 'offen' : state.zu[i].some(Boolean) ? 'zu' : 'fertig');
  const after = (state, i) => { const n = state.hands.length; for (let k = 1; k <= n; k++) { const t = (i + state.dir * k + n * k) % n; if (count(state, t) > 0) return t; } return i; };
  const sorted = (state, hand) => { const v = (c) => height(state.o, wert(c)) + (special(state.o, wert(c)) ? 20 : 0); return hand.slice().sort((a, b) => v(a) - v(b) || (a < b ? -1 : 1)); };
  const source = (state, i) => (stage(state, i) === 'hand' ? state.hands[i] : stage(state, i) === 'offen' ? state.offen[i].filter(Boolean) : []);
  /** Wie viele gleiche Karten liegen oben auf dem Stapel hintereinander? */
  const run = (state) => { const { pile } = state; let n = 0; const r = pile.length ? wert(pile.at(-1)) : ''; while (n < pile.length && wert(pile[pile.length - 1 - n]) === r) n++; return n; };

  /** Alle Möglichkeiten für seat: [{ r, n }], je Wert die größte Zahl zuerst, bei Sonderkarten die kleinste. */
  function plays(state, seat) {
    const from = source(state, seat); const { o } = state; const have = {}; for (const c of from) have[wert(c)] = (have[wert(c)] || 0) + 1; const total = count(state, seat); const out = [];
    const keys = Object.keys(have); if (o.zusammen && keys.length === 1 && stage(state, seat) === 'hand' && !state.stock.length) have[keys[0]] += state.offen[seat].filter((c) => c && wert(c) === keys[0]).length;   // letzte Handkarten zusammen mit offenen
    for (const r of [...ORDER, 'X']) {
      const k = have[r]; if (!k || !fits(state, r)) continue; const list = Array.from({ length: k }, (_, i) => (special(o, r) ? i + 1 : k - i));
      for (const n of list) if (!(o.schluss && special(o, r) && n === total && state.pile.length)) out.push({ r, n });
    }
    return out;
  }
  const pick = (state, seat, card, n) => { const all = [...source(state, seat), ...(stage(state, seat) === 'hand' ? state.offen[seat].filter(Boolean) : [])]; return [card, ...all.filter((c) => c !== card && wert(c) === wert(card))].slice(0, n); };

  /* ------------------------------------------------------------ Ablauf */
  function refill(state, seat) { const h = state.hands[seat]; while (state.stock.length && h.length < state.voll) h.push(state.stock.shift()); state.hands[seat] = sorted(state, h); }
  function go(state, seat) { state.phase = 'spiel'; state.turn = seat; state.fragt = []; }

  /** Karten liegen auf dem Stapel, was folgt daraus? */
  function put(state, seat, cards, ctx) {
    const { o } = state; const r = wert(cards[0]); const say = (de, en, sound) => ctx.emit({ type: 'say', seat, sound, text: { de, en } });
    state.hands[seat] = state.hands[seat].filter((c) => !cards.includes(c)); state.offen[seat] = state.offen[seat].map((c) => (cards.includes(c) ? null : c)); for (const c of cards) delete state.known[c];
    state.pile.push(...cards); state.last = { seat, n: cards.length }; state.neu[seat] = []; refill(state, seat);
    const four = o.vier === 'stapel' ? run(state) >= 4 : o.vier === 'einer' && cards.length >= 4; const fire = burns(o, r) || four; if (four && !burns(o, r)) state.vierer[seat] += 1;
    const done = !count(state, seat); if (done) { state.raus.push(seat); say(state.raus.length === 1 ? 'Als Erster fertig!' : 'Ich bin fertig!', state.raus.length === 1 ? 'I am out first!' : 'I am out!', 'done'); }
    const left = inside(state); if (left.length < 2) { state.letzter = left[0] ?? seat; state.phase = 'ende'; state.turn = null; return; }
    if (o.richtung === r) { state.dir = -state.dir; if (left.length > 2) say('Richtungswechsel!', 'Reverse!', 'swap'); }
    if (fire) { if (four && !done) say(`Vier ${WORDS[r][1]}!`, `Four ${WORDS[r][3]}!`, 'fire'); state.phase = 'brennt'; state.turn = null; state.next = done || !o.nochmal ? after(state, seat) : seat; return; }
    if (!done && stage(state, seat) !== 'hand' && !state.stock.length && state.ansage[seat] !== stage(state, seat)) { state.ansage[seat] = stage(state, seat); if (stage(state, seat) === 'zu') say('Jetzt wird es blind!', 'Now I play blind!', 'last'); }
    if (r === 'A' && o.ass === 'wahl' && !done && left.length > 2) { state.phase = 'wahl'; state.turn = seat; return; }
    let next = after(state, seat); if (o.aussetzen === r) { ctx.emit({ type: 'say', seat: next, sound: 'pass', text: { de: 'Ich setze aus', en: 'I miss a turn' } }); next = after(state, next); }
    offer(state, seat, next);
  }
  /** Kann jemand anders als der Nächste den Vierling voll machen, wird er gefragt. */
  function offer(state, seat, next) {
    const k = run(state); const r = wert(state.pile.at(-1)); state.next = next;
    if (state.o.einwurf && state.o.vier === 'stapel' && k < 4) { const can = seats(state).filter((i) => i !== next && i !== seat && state.hands[i].filter((c) => wert(c) === r).length >= 4 - k); if (can.length) { state.phase = 'einwurf'; state.fragt = can; state.turn = null; return; } }
    go(state, next);
  }
  /** Ohne Grenze kann sich eine Runde endlos im Kreis drehen: Nach zehn Aufnahmen je Spieler zählt, wer noch wie viele Karten hat. */
  const taken = (state) => kit.sum(state.nahm); const limit = (state) => 10 * state.hands.length;
  function take(state, seat, extra, ctx) {
    const got = [...state.pile, ...extra]; if (got.length > 14 && state.last && state.last.seat !== seat) state.turm = (state.turm || 0) | 1 << state.last.seat; state.pile = []; state.last = null; state.hands[seat] = sorted(state, [...state.hands[seat], ...got]); for (const c of got) state.known[c] = seat; state.nahm[seat] += 1;
    ctx.emit({ type: 'sound', name: 'take' });
    if (taken(state) >= limit(state)) { const left = inside(state); state.letzter = left.reduce((a, b) => (count(state, b) > count(state, a) || (count(state, b) === count(state, a) && b === seat) ? b : a)); state.lang = true; state.phase = 'ende'; state.turn = null; return; }
    go(state, state.o.nachnehmen === 'selbst' ? seat : after(state, seat));
  }
  /** Los geht es, wenn alle mit dem Tauschen fertig sind. */
  function start(state) {
    const { o, dealer, alt } = state; const n = state.hands.length; const low = (i) => Math.min(...state.hands[i].map((c) => (special(o, wert(c)) ? 50 : 0) + height(o, wert(c)))); const first = (dealer + 1) % n; let who = first;
    if (o.anfang === 'verlierer' && alt) who = alt.letzter; else if (o.anfang === 'sieger' && alt) who = alt.erster; else if (o.anfang !== 'links') for (let k = 0; k < n; k++) { const i = (first + k) % n; if (low(i) < low(who)) who = i; }
    state.wahl = state.wahl.map(() => null); go(state, who);
  }
  /** Geht gar nichts, nimmt der Tisch den Stapel für den Spieler auf. */
  const stuck = (state) => { const { o, turn } = state; const st = stage(state, turn); return st !== 'zu' && !plays(state, turn).length && !(o.probieren && state.stock.length) && !(o.offenmit && st === 'offen'); };

  /** Die besten Karten offen hinlegen: Sonderkarten und Hohes, dazu gern Gleiches. */
  function best(state, seat) {
    const { o } = state; const all = [...state.hands[seat], ...state.offen[seat]]; const v = (c) => { const r = wert(c); return (special(o, r) ? 30 : 0) + (burns(o, r) ? 3 : 0) + (clear(o, r) ? -2 : 0) + height(o, r) + (r === o.tiefer ? 2 : 0) + (all.filter((x) => wert(x) === r).length - 1) * 1.5; };
    return all.sort((a, b) => v(b) - v(a) || (wert(a) + a < wert(b) + b ? -1 : 1)).slice(0, state.zahl);
  }

  const ranksOf = (cards) => cards.map(wert).sort().join('');

  /* ------------------------------------------------------------- Texte */
  function wants(state) {
    const n = need(state); if (!n) return { de: 'alles erlaubt', en: 'anything goes' }; if (n.joker) return { de: 'nur ein Joker', en: 'only a joker' }; const [de, , en] = WORDS[n.r]; const { gleich } = state.o;
    return n.low ? (gleich ? { de: `${de} oder tiefer`, en: `${en} or lower` } : { de: `tiefer als ${de}`, en: `lower than ${en}` }) : gleich ? { de: `${de} oder höher`, en: `${en} or higher` } : { de: `höher als ${de}`, en: `higher than ${en}` };
  }
  /** Dasselbe ganz kurz für die Leiste oben: „ab 8“, „bis 7“ */
  function brief(state) {
    const n = need(state); if (!n) return { de: 'alles', en: 'anything' }; if (n.joker) return { de: 'nur Joker', en: 'only jokers' }; const r = kit.RANK_NAMES[n.r]; const { gleich } = state.o;
    return n.low ? (gleich ? { de: `bis ${r.de}`, en: `up to ${r.en}` } : { de: `unter ${r.de}`, en: `below ${r.en}` }) : gleich ? { de: `ab ${r.de}`, en: `${r.en} and up` } : { de: `über ${r.de}`, en: `above ${r.en}` };
  }
  function prompt(state, seat) {
    const { phase, turn } = state; if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'tausch') return state.fertig[seat] ? { de: 'Die anderen tauschen noch', en: 'The others are still swapping' } : state.wahl[seat] ? { de: 'Womit willst du sie tauschen?', en: 'What do you want to swap it with?' } : { de: 'Tausch Handkarten gegen deine offenen', en: 'Swap hand cards with your open ones' };
    if (phase === 'brennt') { const ten = burns(state.o, wert(state.pile.at(-1))); const why = ten ? (wert(state.pile.at(-1)) === 'T' ? { de: 'Die Zehn räumt ab', en: 'The ten clears the pile' } : { de: 'Der Joker räumt ab', en: 'The joker clears the pile' }) : { de: 'Vier Gleiche räumen ab', en: 'Four of a kind clears the pile' }; return state.next === seat ? { de: `${why.de}. Du bist dran`, en: `${why.en}. Your turn` } : { de: `${why.de}. ${s(state.next)} ist dran`, en: `${why.en}. ${s(state.next)} to play` }; }
    if (phase === 'probe') { const { ok } = state.probe; const me = state.probe.seat === seat; return ok ? { de: 'Glück gehabt, die passt', en: 'Lucky, it fits' } : me ? { de: 'Passt nicht. Du nimmst den Stapel', en: 'It does not fit. You take the pile' } : { de: `Passt nicht. ${s(state.probe.seat)} nimmt den Stapel`, en: `It does not fit. ${s(state.probe.seat)} takes the pile` }; }
    if (phase === 'einwurf') { const r = wert(state.pile.at(-1)); return state.fragt.includes(seat) ? { de: `Du kannst den Vierling voll machen: ${WORDS[r][1]}!`, en: `You can complete four of a kind: ${WORDS[r][3]}!` } : { de: 'Wirft jemand etwas ein?', en: 'Does anybody cut in?' }; }
    if (turn !== seat) return phase === 'wahl' ? { de: `${s(turn)} bestimmt, wer weiterspielt`, en: `${s(turn)} picks who plays next` } : { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (phase === 'wahl') return { de: 'Dein Ass: Wer ist als Nächster dran?', en: 'Your ace: who plays next?' };
    const st = stage(state, seat); if (st === 'zu') return { de: 'Dreh eine verdeckte Karte um', en: 'Turn over a hidden card' };
    if (!plays(state, seat).length) return stuck(state) ? { de: 'Nichts passt. Du nimmst den Stapel', en: 'Nothing fits. You take the pile' } : state.o.probieren && state.stock.length ? { de: 'Nichts passt. Zieh auf gut Glück oder nimm auf', en: 'Nothing fits. Draw and hope, or pick up' } : { de: 'Nichts passt. Welche offene nimmst du mit?', en: 'Nothing fits. Which open card do you take along?' };
    if (!state.pile.length) return st === 'offen' ? { de: 'Leg eine deiner offenen Karten', en: 'Play one of your open cards' } : { de: 'Du beginnst: Leg eine oder mehrere gleiche', en: 'You lead: play one card or several of a rank' };
    const w = wants(state); return { de: `Du bist dran: ${w.de}`, en: `Your turn: ${w.en}` };
  }
  function tip(state, seat) {
    const { phase, turn, o } = state;
    if (phase === 'tausch' && !state.fertig[seat]) return { de: 'Offene Karten spielst du erst am Ende. Leg dort deine besten hin, zum Beispiel Asse, Zweien und Zehnen.', en: 'You play your open cards at the end. Put your best ones there, such as aces, twos and tens.' };
    if (phase !== 'spiel' || turn !== seat) return null; const st = stage(state, seat); if (st === 'zu') return { de: 'Passt sie, bist du sie los. Passt sie nicht, nimmst du sie mit dem ganzen Stapel.', en: 'If it fits, it is gone. If not, you take it together with the whole pile.' };
    const all = plays(state, seat); if (!all.length) return null; if (all.every(({ r }) => special(o, r)) && state.pile.length) return { de: 'Nur eine Sonderkarte hilft noch. Dafür hast du sie gespart.', en: 'Only a special card helps now. This is what you saved it for.' };
    if (st === 'offen') return { de: 'Deine Hand ist leer, jetzt kommen die offenen Karten dran.', en: 'Your hand is empty, so now you play the open cards.' };
    return state.stock.length ? { de: 'Leg das Niedrigste, was passt, und Gleiches zusammen. Du ziehst danach nach.', en: 'Play the lowest card that fits, and equal cards together. You draw new ones afterwards.' } : { de: 'Der Nachziehstapel ist leer. Jetzt wird deine Hand wirklich kleiner.', en: 'The stock is empty. Now your hand really shrinks.' };
  }
  const actionLabel = (o, n, r) => { const t = many(n, r); return burns(o, r) ? { de: `${t.de}: abräumen`, en: `${t.en}: clear the pile` } : t; };

  return {
    /* Für ai.js: die KI rechnet mit denselben Regeln. */
    ORDER, plays, need, fits, special, burns, clear, height, stage, best,

    setup(ctx) {
      const n = ctx.players; const o = { ...ctx.options }; const want = n * (2 * o.zahl + o.hand); const jokers = o.joker === 'ohne' ? 0 : 2; const copies = o.blatt === 'zwei' || want > 52 + jokers ? 2 : 1;
      const deck = kit.shuffle(kit.buildDeck({ copies, jokers }), ctx.rng); const cut = (k) => Array.from({ length: n }, () => deck.splice(0, k)); const zu = cut(o.zahl); const offen = cut(o.zahl); const hands = cut(o.hand); const blank = hands.map(() => 0);
      const alt = ctx.carry && ctx.carry.letzter < n ? ctx.carry : null;
      const state = { phase: 'tausch', o, zahl: o.zahl, voll: o.hand, copies, hands, offen, zu, stock: deck, pile: [], weg: 0, last: null, turn: null, next: 0, dir: 1, dealer: ctx.dealer, alt, fertig: hands.map(() => false), wahl: hands.map(() => null), fragt: [], probe: null, known: {}, neu: hands.map(() => []), raus: [], letzter: null, lang: false, nahm: blank.slice(), vierer: blank.slice(), blind: blank.slice(), ansage: hands.map(() => ''), goal: ctx.goal || 0, totals: ctx.totals.slice() };
      state.hands = hands.map((h) => sorted(state, h)); ctx.emit({ type: 'deal' });
      if (alt && o.erbe !== 'aus') {   // wie beim Präsidenten: gute Handkarten nach oben, schlechte nach unten, offen für alle
        const k = o.erbe === 'zwei' ? 2 : 1; const { letzter: low, erster: top } = alt; const good = state.hands[low].slice(-k); const bad = state.hands[top].slice(0, k);
        state.hands[low] = sorted(state, [...state.hands[low].slice(0, -k), ...bad]); state.hands[top] = sorted(state, [...state.hands[top].slice(k), ...good]); state.neu[low] = bad; state.neu[top] = good; for (const c of bad) state.known[c] = low; for (const c of good) state.known[c] = top;
        ctx.emit({ type: 'say', sound: 'swap', seat: low, text: { de: 'Hier, meine beste Karte', en: 'Here, take my best card' } });
      }
      if (!o.tauschen) start(state); return state;
    },

    turn: (state) => (state.phase === 'tausch' ? seats(state).filter((i) => !state.fertig[i]) : state.phase === 'einwurf' ? state.fragt : state.phase === 'spiel' || state.phase === 'wahl' ? state.turn : null),

    auto(state) {
      if (state.phase === 'brennt') return { id: 'weg', delay: 1100 };
      if (state.phase === 'probe') return { id: 'weiter', delay: 1400 };
      if (state.phase === 'spiel' && stuck(state)) return { id: 'nimm', delay: 1500 };   // wer nichts hat, muss nicht drücken
      return null;
    },

    legal(state, seat) {
      const { phase, o } = state; const list = [];
      if (phase === 'tausch') {
        if (state.fertig[seat]) return []; const chosen = state.wahl[seat]; const hand = state.hands[seat]; const table = state.offen[seat]; const mine = chosen && hand.includes(chosen);
        for (const card of [...hand, ...table]) { const inHand = hand.includes(card); list.push(chosen && inHand !== mine ? { id: `gegen:${card}`, card } : { id: `wahl:${card}`, card, selected: card === chosen }); }
        list.push({ id: 'fertig', label: { de: 'Fertig', en: 'Done' }, tone: 'gold', pace: 0.8 }); if (ranksOf(best(state, seat)) !== ranksOf(table)) list.push({ id: 'beste', label: { de: 'Beste nach vorn', en: 'Best cards up front' }, tone: 'blue', assist: true, quiet: true }); return list;
      }
      if (phase === 'einwurf') { if (!state.fragt.includes(seat)) return []; const r = wert(state.pile.at(-1)); const k = 4 - run(state); const mine = state.hands[seat].filter((c) => wert(c) === r); for (const card of mine) list.push({ id: `rein:${card}`, card, cards: [card, ...mine.filter((c) => c !== card)].slice(0, k), label: { de: 'Einwerfen', en: 'Cut in' }, hidden: true }); return [...list, { id: 'rein', label: { de: `${many(k, r).de} einwerfen`, en: `Cut in with ${many(k, r).en.toLowerCase()}` }, tone: 'gold', pace: 0.6 }, { id: 'lass', label: { de: 'Lieber nicht', en: 'Rather not' }, tone: 'muted' }]; }
      if (state.turn !== seat) return [];
      if (phase === 'wahl') return seats(state).filter((i) => i !== seat && count(state, i)).map((i) => ({ id: `an:${i}`, label: { de: s(i), en: s(i) }, tone: 'blue' }));
      if (phase !== 'spiel') return []; const st = stage(state, seat);
      if (st === 'zu') return state.zu[seat].map((c, i) => c && { id: `blind:${i}`, card: `?u${seat}-${i}`, pace: 1.2 }).filter(Boolean);
      const all = plays(state, seat); const from = source(state, seat);
      for (const card of from) for (const { r, n } of all) if (r === wert(card)) { const cards = pick(state, seat, card, n); list.push({ id: `leg:${card}:${n}`, card, ...(n > 1 ? { cards } : {}), label: actionLabel(o, n, r), tone: list.some((a) => a.card === card) ? 'blue' : 'gold', hidden: true }); }
      if (!all.length && o.offenmit && st === 'offen') for (const card of from) list.push({ id: `nimm:${card}`, card });
      if (!all.length && o.probieren && state.stock.length) list.push({ id: 'probier', label: { de: 'Blind ziehen', en: 'Draw and hope' }, tone: 'gold' });
      if (state.pile.length && (all.length ? o.freiwillig : !(o.offenmit && st === 'offen'))) list.push({ id: 'nimm', label: { de: 'Stapel nehmen', en: 'Take the pile' }, tone: 'red', ...(all.length ? { quiet: true } : {}) });
      return list;
    },

    apply(state, seat, id, ctx) {
      const [verb, card, n] = id.split(':'); const at = seat ?? state.turn;
      if (verb === 'wahl') state.wahl[seat] = state.wahl[seat] === card ? null : card;
      else if (verb === 'gegen') swap(state, seat, state.wahl[seat], card);
      else if (verb === 'beste') { const top = best(state, seat); for (const c of top) if (state.hands[seat].includes(c)) swap(state, seat, c, state.offen[seat].find((x) => !top.includes(x))); }
      else if (verb === 'fertig') { state.fertig[seat] = true; state.wahl[seat] = null; if (state.fertig.every(Boolean)) start(state); }
      else if (verb === 'leg') put(state, seat, pick(state, seat, card, +n), ctx);
      else if (verb === 'rein') { const r = wert(state.pile.at(-1)); const cards = state.hands[seat].filter((c) => wert(c) === r); put(state, seat, [...(card ? [card] : []), ...cards.filter((c) => c !== card)].slice(0, 4 - run(state)), ctx); }
      else if (verb === 'lass') { state.fragt = state.fragt.filter((i) => i !== seat); if (!state.fragt.length) go(state, state.next); }
      else if (verb === 'an') go(state, +card);
      else if (verb === 'blind') { const c = state.zu[seat][+card]; state.zu[seat][+card] = null; const r = wert(c); probe(state, seat, c, fits(state, r) && !(state.o.schluss && special(state.o, r) && !count(state, seat) && state.pile.length), ctx); state.blind[seat] += state.probe.ok ? 1 : -99; }
      else if (verb === 'probier') { const c = state.stock.shift(); probe(state, seat, c, fits(state, wert(c)), ctx); }
      else if (verb === 'weiter') { const p = state.probe; state.probe = null; if (p.ok) put(state, p.seat, [p.card], ctx); else take(state, p.seat, [p.card], ctx); }
      else if (verb === 'nimm') { const more = card ? [card] : []; state.offen[at] = state.offen[at].map((c) => (c === card ? null : c)); ctx.emit({ type: 'say', seat: at, sound: 'pass', text: { de: 'Ich nehme auf', en: 'I pick up' } }); take(state, at, more, ctx); }
      else if (verb === 'weg') { state.weg += state.pile.length; state.pile = []; state.last = null; ctx.emit({ type: 'sound', name: 'sweep' }); go(state, state.next); }
    },

    explain(state, seat, id) {
      const [verb, card, n] = id.split(':'); const { o } = state;
      if (verb === 'wahl') return state.wahl[seat] === card ? { de: 'die lässt du besser liegen', en: 'better leave that one' } : { de: 'die gehört auf die andere Seite', en: 'that one belongs on the other side' };
      if (verb === 'gegen' || verb === 'beste') return { de: 'starke Karten brauchst du am Ende', en: 'you need strong cards at the end' };
      if (verb === 'fertig') return { de: 'deine offenen Karten sind gut genug', en: 'your open cards are good enough' };
      if (verb === 'rein') return { de: 'der Stapel ist weg, und du bist dran', en: 'the pile goes and you play next' }; if (verb === 'lass') return { de: 'die Karten sind dir gerade mehr wert', en: 'the cards are worth more to you' };
      if (verb === 'an') return { de: 'dort tut es gerade am meisten weh', en: 'it hurts the most there' }; if (verb === 'blind') return { de: 'welche es ist, weiß niemand', en: 'nobody knows which one it is' }; if (verb === 'probier') return { de: 'schlimmer als aufnehmen kann es kaum werden', en: 'it can hardly get worse than picking up' };
      if (verb === 'nimm') return card ? { de: 'die ist offen am wenigsten wert', en: 'it is worth least as an open card' } : { de: 'so sparst du dir eine gute Karte', en: 'this saves you a good card' };
      const r = wert(card); if (+n === count(state, seat)) return { de: 'damit bist du fertig', en: 'that finishes your cards' }; if (run(state) + +n >= 4 && state.pile.length && wert(state.pile.at(-1)) === r && o.vier === 'stapel') return { de: 'vier Gleiche räumen den Stapel ab', en: 'four of a kind clears the pile' };
      if (burns(o, r)) return { de: 'der Stapel ist weg, und du darfst noch einmal', en: 'the pile goes and you play again' }; if (r === '2' && special(o, r)) return { de: 'sonst müsstest du aufnehmen', en: 'otherwise you would have to pick up' }; if (clear(o, r)) return { de: 'der Nächste muss dieselbe Karte schlagen', en: 'the next player has to beat the same card' };
      if (r === o.tiefer) return { de: 'das bringt den Nächsten in Schwierigkeiten', en: 'that puts the next player in trouble' }; if (+n > 1) return { de: `so wirst du ${COUNT.de[n]} Karten auf einmal los`, en: `that gets rid of ${COUNT.en[n]} cards at once` };
      return { de: 'das Niedrigste, was passt', en: 'the lowest card that fits' };
    },

    view(state, seat) {
      const { phase, hands, offen, zu, pile, stock, o, raus } = state; const over = phase === 'ende'; const zones = [];
      hands.forEach((h, i) => {
        zones.push({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.map((c) => show(c, state.neu[i].includes(c) ? { mark: { de: 'neu', en: 'new' } } : {})) : over ? h.map((c) => show(c)) : hide(h.length, `h${i}-`) });
        zones.push({ id: `tisch${i}`, kind: 'tray', owner: i, slots: state.zahl, cards: [...zu[i].map((c, k) => c && (over ? show(c, { slot: k, under: true }) : { id: `?u${i}-${k}`, face: null, slot: k, under: true })), ...offen[i].map((c, k) => c && show(c, { slot: k }))].filter(Boolean) });
      });
      if (stock.length) zones.push({ id: 'stapel', kind: 'stack', count: stock.length, cards: hide(1, 'stapel'), label: { de: 'Stapel', en: 'Stock' } });
      if (pile.length) {
        const n = need(state); const from = Math.max(0, pile.length - 5, Math.min(pile.length - (state.last?.n || 1), n?.at ?? pile.length)); const w = wants(state);
        if (from > 0) zones.push({ id: 'alt', kind: 'stack', count: from, cards: [show(pile[from - 1], { dim: true })] });
        zones.push({ id: 'oben', kind: 'row', cards: pile.slice(from).map((c) => show(c, { by: state.last?.seat, ...(clear(o, wert(c)) ? { dim: true } : {}) })), label: phase === 'brennt' ? undefined : { de: up(w.de), en: up(w.en) } });
      }
      if (state.probe) zones.push({ id: 'probe', kind: 'row', cards: [show(state.probe.card, { by: state.probe.seat, from: state.probe.von })], label: { de: 'Aufgedeckt', en: 'Turned over' } });
      const list = hands.map((h, i) => { const badges = []; const place = raus.indexOf(i); if (over && i === state.letzter) badges.push({ text: { de: 'Letzter', en: 'Last' }, tone: 'red' }); else if (place >= 0) badges.push({ text: { de: `${place + 1}. fertig`, en: `Out, no. ${place + 1}` }, tone: place ? 'green' : 'gold' }); else if (phase === 'tausch' && state.fertig[i]) badges.push({ text: { de: 'bereit', en: 'ready' }, tone: 'green' }); return { cards: h.length, badges }; });
      const facts = []; if (phase !== 'tausch' && !over) facts.push({ label: { de: 'Erlaubt', en: 'Allowed' }, value: brief(state) }); if (o.richtung !== 'aus' && hands.length > 2) facts.push({ label: { de: 'Richtung', en: 'Direction' }, value: state.dir > 0 ? { de: 'links herum', en: 'clockwise' } : { de: 'rechts herum', en: 'counterclockwise' } });
      if (!over && taken(state) >= limit(state) * 0.7) facts.push({ label: { de: 'Aufgenommen', en: 'Piles taken' }, value: { de: `${taken(state)} von ${limit(state)}`, en: `${taken(state)} of ${limit(state)}` } });
      const why = {}; if (phase === 'spiel' && seat === state.turn && need(state)) { const w = wants(state); for (const c of source(state, seat)) why[c] = o.schluss && special(o, wert(c)) ? { de: 'Mit einer Sonderkarte darfst du nicht fertig werden', en: 'You may not finish with a special card' } : { de: `Passt nicht: ${w.de}`, en: `Does not fit: ${w.en}` }; }
      return { phase, prompt: prompt(state, seat), tip: seat >= 0 ? tip(state, seat) : null, dealer: null, idle: seat >= 0 && raus.includes(seat) && !over, counts: true, seats: list, zones, facts, ...(Object.keys(why).length ? { why } : {}) };
    },

    /** Wer übrig bleibt, bekommt einen Strich. Nach Plätzen zählt jeder Rang einen Strich mehr. */
    result(state) {
      if (state.phase !== 'ende') return null; const { raus, letzter, o } = state; const n = state.hands.length; const rest = inside(state).filter((i) => i !== letzter).sort((a, b) => count(state, a) - count(state, b)); const order = [...raus.filter((i) => i !== letzter), ...rest, letzter]; const cards = (i) => ({ de: `noch ${count(state, i)} ${count(state, i) === 1 ? 'Karte' : 'Karten'}`, en: `${count(state, i)} ${count(state, i) === 1 ? 'card' : 'cards'} left` });
      const points = state.hands.map((_, i) => 0 - (o.wertung === 'platz' ? order.indexOf(i) : i === letzter ? 1 : 0)); const totals = state.totals.map((t, i) => t + points[i]); const done = state.goal && Math.min(...totals) <= -state.goal;
      const feats = state.hands.map((_, i) => [state.vierer[i] > 0 && 'vierling', i !== letzter && state.blind[i] === state.zahl && 'hellseher', i !== letzter && !state.nahm[i] && 'federleicht', i === order[0] && !count(state, i) && 'erster', state.turm >> i & 1 && 'turm'].filter(Boolean));
      return {
        points, winners: order.slice(0, -1), ...(feats.some((f) => f.length) ? { feats } : {}), carry: { erster: order[0], letzter }, nextDealer: letzter, ...(done ? { matchOver: true } : {}),
        heads: state.hands.map((_, i) => (i === letzter ? { de: 'Du bist übrig geblieben', en: 'You are the last one left' } : i === order[0] && !count(state, i) ? { de: 'Du bist als Erster fertig!', en: 'You are out first!' } : { de: 'Geschafft!', en: 'You made it!' })),
        title: { de: `Letzter: {s${letzter}}`, en: `Last: {s${letzter}}` }, lines: order.map((i, k) => ({ label: { de: `${k + 1}. {s${i}}`, en: `${k + 1}. {s${i}}` }, value: count(state, i) ? cards(i) : { de: 'fertig', en: 'out' } })),
        notes: state.lang ? [{ de: `Der Stapel wurde ${limit(state)} Mal aufgenommen. Dann ist Schluss, und die meisten Karten verlieren.`, en: `The pile was taken ${limit(state)} times. Then the round ends and the most cards lose.` }] : n > 2 && !state.nahm[order[0]] ? [{ de: `Fertig, ohne ein einziges Mal aufzunehmen: {s${order[0]}}`, en: `Out without ever picking up: {s${order[0]}}` }] : [],
      };
    },

    /** Alles Unbekannte neu verteilen: fremde Hände, Stapel und sämtliche verdeckten Karten, auch die eigenen. */
    determinize(state, seat, rng) {
      const d = kit.clone(state); const keep = d.hands.map((h, i) => (i === seat ? h : h.filter((c) => d.known[c] === i))); const pool = kit.shuffle([...d.hands.flatMap((h, i) => h.filter((c) => !keep[i].includes(c))), ...d.zu.flat().filter(Boolean), ...d.stock], rng);
      d.hands = d.hands.map((h, i) => (i === seat ? h : sorted(d, [...keep[i], ...pool.splice(0, h.length - keep[i].length)]))); d.zu = d.zu.map((z) => z.map((c) => (c ? pool.pop() : null))); d.stock = pool; d.wahl = d.wahl.map((c, i) => (i === seat ? c : null)); d.neu = d.neu.map((c, i) => (i === seat ? c : [])); return d;
    },
  };

  function probe(state, seat, card, ok, ctx) { state.probe = { seat, card, ok, von: state.phase === 'spiel' && stage(state, seat) === 'hand' ? 'stapel' : `tisch${seat}` }; state.phase = 'probe'; state.turn = null; ctx.emit({ type: 'flip' }); }
  /** Zwei eigene Karten tauschen, eine aus der Hand, eine offene. Die Reihenfolge ist egal. */
  function swap(state, seat, a, b) {
    const [inner, outer] = state.hands[seat].includes(a) ? [a, b] : [b, a]; state.offen[seat] = state.offen[seat].map((c) => (c === outer ? inner : c)); state.hands[seat] = sorted(state, [...state.hands[seat].filter((c) => c !== inner), outer]);
    delete state.known[inner]; state.known[outer] = seat; state.wahl[seat] = null;
  }
};
