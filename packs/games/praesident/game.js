/*
 * Präsident (Bettler, Kapitalismus). Wer zuerst alle Karten los ist, wird Präsident und
 * bekommt in der nächsten Runde vom Letzten dessen beste Karten.
 *
 * state.phase:  abgabe → der Letzte gibt seine besten Karten her (automatisch, mit Pause)
 *               geben  → Präsident und Vize suchen aus, was sie zurückgeben (gleichzeitig)
 *               spiel  → state.turn legt mehr oder passt
 *               gabe    → (Hausregel) nach Siebenen oder Zehnen sucht der Spieler Karten aus, die er weitergibt oder abwirft
 *               raeumen → niemand kommt darüber, der Stapel geht weg (automatisch)
 *               ende
 * state.top = { seat, cards, art, i } ist das, was zu schlagen ist, pile alles darunter. rang[sitz] = Platz der letzten Runde.
 *
 * Eine Kombination ist { art, i, n, cards }. art: satz (gleiche Karten) oder reihe (aufeinanderfolgende). i ist die Stelle des
 * Werts in ORDER (0 = Drei, 12 = Zwei, 13 = Joker), bei einer Reihe die der niedrigsten Karte. state.regeln sind die Hausregeln.
 */
export default (kit) => {
  const { rank, suit, show, hide, SUIT_NAMES } = kit;
  const ORDER = '3456789TJQKA2';                      // die Zwei ist am höchsten
  const WORDS = {
    2: ['Zwei', 'Zweien', 'two', 'twos'], 3: ['Drei', 'Dreien', 'three', 'threes'], 4: ['Vier', 'Vieren', 'four', 'fours'], 5: ['Fünf', 'Fünfen', 'five', 'fives'],
    6: ['Sechs', 'Sechsen', 'six', 'sixes'], 7: ['Sieben', 'Siebenen', 'seven', 'sevens'], 8: ['Acht', 'Achten', 'eight', 'eights'], 9: ['Neun', 'Neunen', 'nine', 'nines'],
    X: ['Joker', 'Joker', 'joker', 'jokers'], T: ['Zehn', 'Zehnen', 'ten', 'tens'], J: ['Bube', 'Buben', 'jack', 'jacks'], Q: ['Dame', 'Damen', 'queen', 'queens'], K: ['König', 'Könige', 'king', 'kings'], A: ['Ass', 'Asse', 'ace', 'aces'],
  };
  const COUNT = { de: ['', 'ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht'], en: ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'] };
  const up = (text) => text[0].toUpperCase() + text.slice(1);
  /** „Zwei Könige“, „Ein König“, „Eine Drei“ */
  const many = (n, r) => (n === 1 ? { de: `${'JKAX'.includes(r) ? 'Ein' : 'Eine'} ${WORDS[r][0]}`, en: `${'8A'.includes(r) ? 'An' : 'A'} ${WORDS[r][2]}` } : { de: `${up(COUNT.de[n])} ${WORDS[r][1]}`, en: `${up(COUNT.en[n])} ${WORDS[r][3]}` });

  /** So wird ohne Hausregeln gespielt. Ältere Spielstände haben noch kein state.regeln. */
  const GRUND = { karten: '52', joker: 'ohne', dreischlaegt: false, raeumt: 'keine', bubedreht: false, sieben: false, zehn: false, reihen: 'keine', gleich: 'nein', viervoll: false, mehrschlaegt: false, farbsperre: false, ende: 'alles', sturz: false, kreuzdrei: false, tauschzahl: 'zwei', rueckgabe: 'frei' };
  const rules = (state) => state.regeln || GRUND;
  const JOKER = 13; const EIGHT = 5; const SEVEN = 4; const TEN = 7; const JACK = 8;
  const isJoker = (c) => c[0] === 'X';
  const at = (c) => (isJoker(c) ? JOKER : ORDER.indexOf(rank(c)));
  const letter = (i) => (i === JOKER ? 'X' : ORDER[i]);
  /** Dreht sich die Rangfolge gerade um? Eine Revolution gilt bis zum Rundenende, ein Bube nur für diesen Stapel. */
  const flipped = (state) => !!state.umgedreht !== !!state.kurz;
  const hi = (state, i) => (i === JOKER ? 13 : flipped(state) ? 12 - i : i);
  const height = (state, r) => hi(state, ORDER.indexOf(r));
  /** Stelle der höchsten und der niedrigsten Karte im Spiel. Mit 32 Karten ist das Ass am höchsten. */
  const best = (state) => (rules(state).karten === '32' ? 11 : 12);
  const least = (state) => (rules(state).karten === '32' ? 4 : 0);
  const sorted = (hand) => hand.slice().sort((a, b) => at(a) - at(b) || (suit(a) < suit(b) ? -1 : 1));
  const inside = (state) => state.hands.map((_, s) => s).filter((s) => state.hands[s].length);
  const after = (state, seat, ok) => { const n = state.hands.length; for (let k = 1; k <= n; k++) { const s = (seat + k) % n; if (ok(s)) return s; } return null; };

  /* ------------------------------------------------------------ Ränge */
  /** Name zum Platz (0 = Erster) bei n Spielern. */
  function title(place, n) {
    if (place === 0) return { de: 'Präsident', en: 'President' };
    if (place === n - 1) return { de: 'Bettler', en: 'Beggar' };
    if (n > 3 && place === 1) return { de: 'Vize', en: 'Vice' };
    if (n > 3 && place === n - 2) return { de: 'Knecht', en: 'Peasant' };
    return { de: 'Bürger', en: 'Citizen' };
  }
  /** Wer tauscht mit wem? [von unten, nach oben, wie viele] */
  function swaps(order, many) {
    const n = order.length; const [a, b, c] = { eins: [1, 0, 0], zwei: [2, 1, 0], drei: [3, 2, 1] }[many || 'zwei'];
    return [[order[n - 1], order[0], a], [order[n - 2], order[1], n > 3 ? b : 0], [order[n - 3], order[2], n > 5 ? c : 0]].filter((x) => x[2]);
  }

  /* ------------------------------------------------------- Kombinationen */
  /** Was gerade zu schlagen ist: { art, i, n } oder null. */
  const target = (state) => { const t = state.top; return t && { art: t.art || 'satz', i: t.i ?? at(t.cards[0]), n: t.cards.length }; };
  const suitsOf = (cards) => cards.filter((c) => !isJoker(c)).map(suit).sort().join('');

  /** Schlägt eine Kombination das, was liegt? */
  function beats(state, top, art, i, n) {
    if (!top) return true; const r = rules(state);
    if (art === 'satz' && n >= 4 && state.vier === 'raeumen') return true;                 // Ein Vierling schlägt alles
    if (art !== top.art) return false;
    if (art === 'satz' && r.mehrschlaegt && n > top.n) return true;
    return n === top.n && (hi(state, i) > hi(state, top.i) || (r.gleich !== 'nein' && i === top.i));
  }

  /** Karten für einen Satz: erst echte, dann Joker. Mit Farbzwang müssen die Farben genau stimmen. first liegt sicher dabei. */
  function fillSet(group, wild, n, lock, first) {
    const own = first && !isJoker(first) ? [first, ...group.filter((c) => c !== first)] : group; const jokers = first && isJoker(first) ? [first, ...wild.filter((c) => c !== first)] : wild;
    if (!lock) { const real = Math.min(own.length, first && isJoker(first) ? n - 1 : n); return [...own.slice(0, real), ...jokers.slice(0, n - real)]; }
    const out = []; let free = 0;
    for (const s of lock) { const c = own.find((x) => suit(x) === s && !out.includes(x)); if (c) out.push(c); else free += 1; }
    if (free > jokers.length || !out.length || (first && !isJoker(first) && !out.includes(first))) return null; return [...out, ...jokers.slice(0, free)];
  }

  /** Alle Kombinationen, die seat jetzt legen darf, je Art, Wert und Anzahl eine. */
  function combos(state, seat) {
    const r = rules(state); const hand = state.hands[seat]; const top = target(state); const out = []; const groups = []; for (const c of hand) (groups[at(c)] ||= []).push(c);
    const wild = r.joker === 'ersatz' ? groups[JOKER] || [] : []; const lock = top && state.sperre ? state.sperre : null;
    const add = (art, i, n, cards) => { if (cards && (!state.muss || cards.includes(state.muss))) out.push({ art, i, n, cards }); };
    for (let i = 0; i <= JOKER; i++) {
      const g = groups[i]; if (!g) continue; const own = g.length; const more = i < JOKER ? wild.length : 0;
      const sizes = []; for (let n = own; n > 0; n--) sizes.push(n); for (let n = own + 1; n <= own + more; n++) sizes.push(n);
      for (const n of sizes) if (beats(state, top, 'satz', i, n)) {
        const bomb = n >= 4 && state.vier === 'raeumen'; add('satz', i, n, fillSet(state.muss && g.includes(state.muss) ? [state.muss, ...g.filter((c) => c !== state.muss)] : g, i < JOKER ? wild : [], n, i < JOKER && !bomb && n === top?.n ? lock : null));
      }
    }
    if (r.dreischlaegt && top && top.art === 'satz' && top.i === JOKER && top.n === 1) { const c = hand.find((x) => x.startsWith('S3')); if (c) out.unshift({ art: 'satz', i: 0, n: 1, cards: [c], pik: true }); }
    if (r.reihen !== 'keine' && (!top || top.art === 'reihe') && hand.length > 2) runs(state, groups, wild, top, lock, add);
    return out;
  }
  /** Reihen: mindestens drei Werte hintereinander, in einer Farbe oder bunt. Joker füllen Lücken, wenn sie jede Karte ersetzen. */
  function runs(state, groups, wild, top, lock, add) {
    const one = rules(state).reihen === 'farbe';
    for (const s of one ? (lock ? [lock[0]] : kit.SUITS) : ['']) {
      const line = []; for (let i = 0; i < 13; i++) line.push((groups[i] || []).find((c) => !one || suit(c) === s) || null);
      for (let i = 0; i < 11; i++) {
        if (!top && !line[i]) continue; const cards = []; let free = 0;
        for (let k = i; k < 13; k++) {
          if (line[k]) cards.push(line[k]); else { if (free >= wild.length) break; cards.push(wild[free]); free += 1; }
          const n = k - i + 1; if (n < 3 || n - free < 2 || (!top && !line[k])) continue;
          if (beats(state, top, 'reihe', i, n)) add('reihe', i, n, cards.slice());
          if (top && n >= top.n) break;
        }
      }
    }
  }
  /** Dieselbe Kombination, aber mit genau dieser Karte dabei. null, wenn das nicht geht. */
  function withCard(state, seat, m, card) {
    if (m.cards.includes(card)) return m.art === 'reihe' || m.pik ? m : { ...m, cards: [card, ...m.cards.filter((c) => c !== card)] }; if (m.pik) return null;
    const i = at(card);
    if (m.art === 'reihe') { if (isJoker(card) || i < m.i || i >= m.i + m.n || (rules(state).reihen === 'farbe' && suit(card) !== suitsOf(m.cards)[0])) return null; const cards = m.cards.slice(); cards[i - m.i] = card; return { ...m, cards }; }
    if (i !== m.i && !(isJoker(card) && m.cards.some(isJoker))) return null;
    const lock = m.n === target(state)?.n && !(m.n >= 4 && state.vier === 'raeumen') && m.i < JOKER ? state.sperre : null; const hand = state.hands[seat];
    const cards = fillSet(hand.filter((c) => at(c) === m.i), rules(state).joker === 'ersatz' && m.i < JOKER ? hand.filter(isJoker) : [], m.n, lock, card); return cards && cards.includes(card) && (!state.muss || cards.includes(state.muss)) ? { ...m, cards: [card, ...cards.filter((c) => c !== card)] } : null;
  }
  /** Für Tests und die einfache KI: nur Wert und Anzahl. */
  const plays = (state, seat) => combos(state, seat).map((m) => ({ r: letter(m.i), n: m.n }));

  /** Namen: „Zwei Könige“, „Herz 5 bis 8“ */
  const short = (i) => ({ de: 'JQKA'.includes(ORDER[i]) ? WORDS[ORDER[i]][0] : ORDER[i] === 'T' ? '10' : ORDER[i], en: 'JQKA'.includes(ORDER[i]) ? WORDS[ORDER[i]][2] : ORDER[i] === 'T' ? '10' : ORDER[i] });
  function nameOf(state, m) {
    if (m.art !== 'reihe') return many(m.n ?? m.cards.length, letter(m.i ?? at(m.cards[0])));
    const a = short(m.i); const b = short(m.i + m.cards.length - 1); const s = rules(state).reihen === 'farbe' ? SUIT_NAMES[suitsOf(m.cards)[0]] : null;
    return { de: `${s ? s.de : 'Straße'} ${a.de} bis ${b.de}`, en: s ? `${s.en} ${a.en} to ${b.en}` : `Straight ${a.en} to ${b.en}` };
  }

  /** Wer mit dieser Karte fertig wird, ist mit der Hausregel „Verbotene letzte Karte“ der neue Bettler. */
  function spoils(state, m) {
    const r = rules(state); if (r.ende === 'alles') return false;
    const act = (c) => { const i = at(c); return (i === EIGHT && (r.raeumt === 'acht' || r.raeumt === 'beide')) || (i === JACK && r.bubedreht) || (i === SEVEN && r.sieben) || (i === TEN && r.zehn); };
    return m.cards.some((c) => isJoker(c) || at(c) === (state.umgedreht ? least(state) : best(state)) || (r.ende === 'sonder' && act(c)));
  }
  /** Räumt diese Kombination den Stapel sofort ab? */
  function clears(state, m) {
    const r = rules(state); if (m.pik) return true; if (m.art !== 'satz') return false;
    if (m.n >= 4 && state.vier === 'raeumen') return true;
    if ((r.raeumt === 'zwei' || r.raeumt === 'beide') && m.i === best(state)) return true;
    if ((r.raeumt === 'acht' || r.raeumt === 'beide') && m.i === EIGHT) return true;
    return r.viervoll && r.gleich !== 'nein' && state.haufen >= 4;
  }

  /* ------------------------------------------------------------ Ablauf */
  function lead(state, seat) { state.phase = 'spiel'; state.top = null; state.pile = []; state.passed = state.hands.map(() => false); state.turn = seat; state.kurz = false; state.sperre = null; state.haufen = 0; state.wisch = false; }

  /** Nach einem Zug: Wer kommt jetzt? Kommt der Stapel wieder bei dem an, der ihn hält, wird abgeräumt. */
  function advance(state) {
    const next = after(state, state.turn, (s) => s === state.top.seat || (state.hands[s].length && !state.passed[s]));
    if (next === state.top.seat) { state.phase = 'raeumen'; state.turn = null; } else state.turn = next;
  }

  /** ctx fehlt, wenn die KI vorausrechnet: Dann bleibt der Tisch still. */
  function put(state, seat, m, ctx) {
    const r = rules(state); const { cards, n } = m; const say = (event) => { if (ctx) ctx.emit(event); }; const prev = target(state); const before = state.top;
    const hand = state.hands[seat] = state.hands[seat].filter((c) => !cards.includes(c));
    const spoilt = !hand.length && spoils(state, m); const same = prev && prev.art === m.art && prev.i === m.i && prev.n === n && !m.pik;
    if (before) state.pile.push(...before.cards);
    state.haufen = m.art === 'satz' ? (prev && prev.art === 'satz' && prev.i === m.i ? state.haufen || 0 : 0) + n : 0;
    if (r.farbsperre && prev && prev.n === n && prev.art === m.art && suitsOf(before.cards).length === n && suitsOf(before.cards) === suitsOf(cards) && (m.art === 'satz' || r.reihen === 'farbe')) state.sperre = suitsOf(cards);
    state.top = { seat, cards, art: m.art, i: m.i }; state.neu[seat] = []; state.muss = null;
    if (state.wieder) state.passed = state.passed.map(() => false);
    const quad = m.art === 'satz' && n >= 4; const bang = quad && state.vier !== 'normal'; const wipe = clears(state, m); state.wisch = wipe; if (quad) state.vierer = (state.vierer || 0) | 1 << seat;
    if (!hand.length) finish(state, seat, spoilt, say);
    else if (bang) say({ type: 'say', sound: 'double', seat, text: { de: `${many(n, letter(m.i)).de}!`, en: `${many(n, letter(m.i)).en}!` } });
    else if (hand.length === 1) say({ type: 'say', sound: 'last', seat, text: { de: 'Letzte Karte!', en: 'Last card!' } });
    if (bang && state.vier === 'revolution') { state.umgedreht = !state.umgedreht; say({ type: 'bonus', sound: 'fire', seat, text: { de: 'Revolution!', en: 'Revolution!' } }); }
    if (r.bubedreht && m.art === 'satz' && m.i === JACK && !wipe) { state.kurz = !state.kurz; say({ type: 'bonus', sound: 'swap', seat, text: { de: 'Umgedreht!', en: 'Turned around!' } }); }
    if (over(state)) return;
    state.turn = seat; state.aus = !!same && r.gleich === 'aussetzen';
    const gives = hand.length && m.art === 'satz' && !bang && ((r.sieben && m.i === SEVEN) || (r.zehn && m.i === TEN));
    if (gives) { state.phase = 'gabe'; state.gabe = { seat, n: Math.min(n, hand.length), art: m.i === SEVEN ? 'sieben' : 'zehn', an: after(state, seat, (s) => s !== seat && state.hands[s].length) }; state.wahl[seat] = []; return; }
    goOn(state, say);
  }
  /** Nach dem Legen und allem, was die Karten bewirken: abräumen, jemanden überspringen oder einfach weiter. */
  function goOn(state, say) {
    state.phase = 'spiel';
    if (state.wisch) { state.phase = 'raeumen'; state.turn = null; return; }
    advance(state);
    if (state.aus && state.phase === 'spiel') { say({ type: 'say', seat: state.turn, sound: 'pass', text: { de: 'Ich setze aus', en: 'I am skipped' } }); advance(state); }
    state.aus = false;
  }
  /** seat hat keine Karten mehr. spoilt: mit einer verbotenen Karte, dann ist er ganz unten. */
  function finish(state, seat, spoilt, say) {
    const n = state.hands.length;
    if (spoilt) { state.unten.push(seat); say({ type: 'say', sound: 'bust', seat, text: { de: 'Verbotene letzte Karte!', en: 'Forbidden last card!' } }); return; }
    state.order.push(seat); const place = state.order.length - 1; const t = title(place, n); if (!place) state.vorsprung = Math.min(...state.hands.filter((_, s) => s !== seat).map((h) => h.length));
    say({ type: 'say', sound: 'done', seat, text: place === 0 ? { de: 'Fertig! Ich bin Präsident', en: 'Done! I am President' } : { de: `Fertig! ${t.de}`, en: `Done! ${t.en}` } });
    say({ type: 'bonus', seat, text: `+${n - 1 - place}` });
    const old = state.rang ? state.rang.indexOf(0) : -1;
    if (rules(state).sturz && place === 0 && old >= 0 && old !== seat && state.hands[old].length) {
      state.weg = { seat: old, cards: state.hands[old] }; state.hands[old] = []; state.unten.push(old); say({ type: 'say', seat: old, sound: 'bust', text: { de: 'Gestürzt!', en: 'Overthrown!' } });
    }
  }
  /** Hat nur noch einer Karten, ist die Runde vorbei. Wer unten steht, kommt hinter ihn, der Erste davon ganz zuletzt. */
  function over(state) {
    const rest = inside(state); if (rest.length > 1) return false;
    state.order.push(...rest); if (state.unten) state.order.push(...state.unten.slice().reverse()); state.phase = 'ende'; state.turn = null; return true;
  }
  /** Weitergegebene oder abgeworfene Karten nach Siebenen und Zehnen. */
  function hand7(state, cards, ctx) {
    const { seat, art, an } = state.gabe; const say = (event) => { if (ctx) ctx.emit(event); }; state.hands[seat] = state.hands[seat].filter((c) => !cards.includes(c)); state.wahl[seat] = []; state.gabe = null;
    if (art === 'zehn') { state.pile.push(...cards); say({ type: 'bonus', seat, sound: 'sweep', text: `−${cards.length}` }); } else {
      state.hands[an] = sorted([...state.hands[an], ...cards]); state.neu[an] = cards.slice(); say({ type: 'bonus', seat: an, sound: 'swap', text: `+${cards.length}` });
      if (state.known) for (const c of cards) { for (const k of state.known) delete k[c]; state.known[seat][c] = an; }
    }
    if (!state.hands[seat].length) finish(state, seat, false, say);
    if (!over(state)) goOn(state, say);
  }

  /** Los geht es: beim ersten Mal, wer die niedrigste Karte hat, danach je nach Hausregel. */
  function start(state) {
    if (state.rang) { lead(state, state.anfang === 'praesident' ? state.rang.indexOf(0) : state.rang.indexOf(state.hands.length - 1)); return; }
    const card = `C${ORDER[least(state)]}.0`; lead(state, state.hands.findIndex((h) => h.includes(card))); if (rules(state).kreuzdrei) state.muss = card;
  }

  /* ------------------------------------------------------------- Texte */
  function prompt(state, seat) {
    const { phase, turn, top, tausch } = state; const s = (i) => `{s${i}}`;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'abgabe') {
      const t = tausch.find((x) => x.von === seat || x.an === seat);
      if (!t) return { de: 'Die Karten werden getauscht', en: 'Cards are being swapped' };
      const n = t.karten.length;
      if (t.von === seat) return n === 1 ? { de: `${s(t.an)} bekommt deine beste Karte`, en: `${s(t.an)} gets your best card` } : { de: `${s(t.an)} bekommt deine ${COUNT.de[n]} besten Karten`, en: `${s(t.an)} gets your ${COUNT.en[n]} best cards` };
      return n === 1 ? { de: `${s(t.von)} gibt dir die beste Karte`, en: `${s(t.von)} gives you their best card` } : { de: `${s(t.von)} gibt dir die ${COUNT.de[n]} besten Karten`, en: `${s(t.von)} gives you their ${COUNT.en[n]} best cards` };
    }
    if (phase === 'geben') {
      const t = tausch.find((x) => x.an === seat && !x.fertig);
      if (t) { const k = t.karten.length; return { de: k === 1 ? `Such eine Karte für ${s(t.von)} aus` : `Such ${COUNT.de[k]} Karten für ${s(t.von)} aus`, en: k === 1 ? `Pick a card for ${s(t.von)}` : `Pick ${COUNT.en[k]} cards for ${s(t.von)}` }; }
      const who = tausch.find((x) => !x.fertig); return { de: `${s(who.an)} sucht aus, was zurückgeht`, en: `${s(who.an)} is choosing what to give back` };
    }
    if (phase === 'gabe') {
      const { seat: who, n, art, an } = state.gabe; if (who !== seat) return art === 'sieben' ? { de: `${s(who)} gibt etwas an ${s(an)} weiter`, en: `${s(who)} passes something on to ${s(an)}` } : { de: `${s(who)} wirft Karten ab`, en: `${s(who)} throws cards away` };
      const k = { de: n === 1 ? 'eine Karte' : `${COUNT.de[n]} Karten`, en: n === 1 ? 'one card' : `${COUNT.en[n]} cards` };
      return art === 'sieben' ? { de: `Sieben: Such ${k.de} für ${s(an)} aus`, en: `Seven: pick ${k.en} for ${s(an)}` } : { de: `Zehn: Wirf ${k.de} ab`, en: `Ten: throw away ${k.en}` };
    }
    const what = top && nameOf(state, { ...target(state), cards: top.cards });
    if (phase === 'raeumen') {
      const next = nextLead(state); const bomb = state.wisch || (top.cards.length === 4 && state.vier === 'raeumen'); const lone = top.cards.length === 1;
      const why = bomb ? { de: `${what.de} ${lone ? 'räumt' : 'räumen'} ab`, en: `${what.en} ${lone ? 'clears' : 'clear'} the pile` } : { de: 'Niemand kommt darüber', en: 'Nobody can beat that' };
      return next === seat ? { de: `${why.de}. Du beginnst neu`, en: `${why.en}. You start afresh` } : { de: `${why.de}. ${s(next)} beginnt neu`, en: `${why.en}. ${s(next)} starts afresh` };
    }
    if (turn !== seat) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (!top && state.muss) { const w = WORDS[rank(state.muss)]; return { de: `Du beginnst, und die Kreuz-${w[0]} muss dabei sein`, en: `You lead, and the ${w[2]} of clubs must be included` }; }
    if (!top) return rules(state).reihen !== 'keine' ? { de: 'Du beginnst: Leg gleiche Karten oder eine Reihe', en: 'You lead: play cards of a rank, or a run' } : { de: 'Du beginnst: Leg eine oder mehrere gleiche', en: 'You lead: play one card or several of a rank' };
    if (!combos(state, seat).length) return { de: 'Da kommst du nicht drüber', en: 'You cannot beat that' };
    const lower = flipped(state); const goal = target(state);
    if (goal.art === 'reihe') return lower ? { de: `Eine niedrigere Reihe mit ${goal.n} Karten, oder passen`, en: `A lower run of ${goal.n} cards, or pass` } : { de: `Eine höhere Reihe mit ${goal.n} Karten, oder passen`, en: `A higher run of ${goal.n} cards, or pass` };
    if (goal.i === JOKER && goal.n === 1 && rules(state).dreischlaegt) return { de: 'Die Pik-Drei schlägt den Joker', en: 'The three of spades beats the joker' };
    if (rules(state).gleich !== 'nein' || goal.n > 4) {
      const w = WORDS[letter(goal.i)]; const k = goal.n < 5 ? { de: ['', 'Eine Karte', 'Ein Paar', 'Ein Drilling', 'Vier Gleiche'][goal.n], en: ['', 'One card', 'A pair', 'Three of a kind', 'Four of a kind'][goal.n] } : { de: `${up(COUNT.de[goal.n])} Gleiche`, en: up(COUNT.en[goal.n]) }; const eq = rules(state).gleich !== 'nein';
      return eq ? { de: `${k.de}: ${w[0]} oder ${lower ? 'niedriger' : 'höher'}, oder passen`, en: `${k.en}: ${w[2]} or ${lower ? 'lower' : 'higher'}, or pass` } : { de: `${k.de} ${lower ? 'unter' : 'über'} ${w[0]}, oder passen`, en: `${k.en} ${lower ? 'below' : 'above'} ${w[2]}, or pass` };
    }
    const [d, , e] = WORDS[letter(goal.i)]; const n = top.cards.length;
    if (n === 1) return lower ? { de: `Niedriger als ${d}, oder passen`, en: `Lower than ${e}, or pass` } : { de: `Höher als ${d}, oder passen`, en: `Higher than ${e}, or pass` };
    if (n === 2) return lower ? { de: `Ein Paar niedriger als ${d}, oder passen`, en: `A pair lower than ${e}, or pass` } : { de: `Ein Paar höher als ${d}, oder passen`, en: `A pair higher than ${e}, or pass` };
    if (n === 3) return lower ? { de: `Einen Drilling niedriger als ${d}, oder passen`, en: `Three of a kind lower than ${e}, or pass` } : { de: `Einen Drilling höher als ${d}, oder passen`, en: `Three of a kind higher than ${e}, or pass` };
    return lower ? { de: `Vier niedriger als ${d}, oder passen`, en: `Four of a kind lower than ${e}, or pass` } : { de: `Vier höher als ${d}, oder passen`, en: `Four of a kind higher than ${e}, or pass` };
  }
  const nextLead = (state) => (state.hands[state.top.seat].length ? state.top.seat : after(state, state.top.seat, (s) => state.hands[s].length));

  function tip(state, seat) {
    const { phase, top, turn } = state; const hand = state.hands[seat] || [];
    if (phase === 'geben' && state.tausch.some((x) => x.an === seat && !x.fertig)) return { de: 'Gib niedrige Karten weg, die zu keinem Paar gehören. Die neuen Karten sind markiert.', en: 'Give away low cards that are not part of a pair. The new cards are marked.' };
    if (phase === 'abgabe' && state.anfang === 'bettler' && state.rang[seat] === state.hands.length - 1) return { de: 'Dafür beginnst du gleich und wirst deine niedrigen Karten los.', en: 'In return you lead first and can get rid of your low cards.' };
    if (phase !== 'spiel' || turn !== seat) return null;
    const r = rules(state);
    if (r.ende !== 'alles' && hand.length < 5 && hand.length > 1 && hand.some((c) => spoils(state, { cards: [c] }))) return { de: 'Heb dir für den Schluss keine verbotene Karte auf, sonst wirst du Bettler.', en: 'Do not keep a forbidden card for the end, or you become the Beggar.' };
    if (state.kurz) return { de: 'Der Bube hat alles umgedreht: Bis der Stapel weg ist, schlägt niedrig hoch.', en: 'The jack turned things around: until the pile is cleared, low beats high.' };
    if (state.umgedreht) return { de: 'Revolution! Jetzt ist die Drei am höchsten und die Zwei am niedrigsten.', en: 'Revolution! Threes are now highest and twos lowest.' };
    if (!top && r.reihen !== 'keine') return { de: `Drei oder mehr Karten hintereinander${r.reihen === 'farbe' ? ' in einer Farbe' : ''} sind eine Reihe. So wirst du viele auf einmal los.`, en: `Three or more cards in a row${r.reihen === 'farbe' ? ' of one suit' : ''} make a run. That gets rid of many at once.` };
    if (!top && r.karten === '32') return { de: 'Fang mit niedrigen Karten an und leg gleiche zusammen. Die Sieben ist am niedrigsten, das Ass am höchsten.', en: 'Start low and play equal cards together. Sevens are lowest, aces are highest.' };
    if (!top) return { de: 'Fang mit niedrigen Karten an und leg gleiche zusammen. Die Drei ist am niedrigsten, die Zwei am höchsten.', en: 'Start low and play equal cards together. Threes are lowest, twos are highest.' };
    if (!combos(state, seat).length) return null;
    if (state.sperre) return { de: 'Farbzwang: Zweimal lag dieselbe Farbe, jetzt muss sie jeder treffen.', en: 'Suit lock: the same suit was played twice, now everyone has to match it.' };
    if (hand.length > 5 && hi(state, target(state).i) >= 9) return { de: 'Der Stapel ist schon hoch. Deine besten Karten sind später oft mehr wert.', en: 'The pile is high already. Your best cards are often worth more later.' };
    return state.wieder ? { de: 'Wer passt, darf später trotzdem wieder mitlegen.', en: 'If you pass, you may still join in again later.' } : { de: 'Wer passt, ist raus, bis der Stapel abgeräumt wird.', en: 'If you pass, you are out until the pile is cleared.' };
  }

  /** Der Obere gibt back an den Unteren zurück. */
  function giveBack(state, t, back) {
    t.fertig = true; state.wahl[t.an] = []; state.hands[t.an] = state.hands[t.an].filter((c) => !back.includes(c)); state.hands[t.von] = sorted([...state.hands[t.von], ...back]); state.neu[t.von] = back.slice();
    for (const c of back) { delete state.known[t.von][c]; state.known[t.an][c] = t.von; }
  }

  return {
    /* Für ai.js: die KI rechnet mit denselben Regeln. */
    plays, height, ORDER, combos, rules, hi, at, isJoker, spoils, put, lead, advance, hand7, inside, nextLead: (state) => nextLead(state), target,

    setup(ctx) {
      const n = ctx.players; const { tausch, anfang, vier, passen } = ctx.options; const hands = Array.from({ length: n }, () => []);
      const r = {}; for (const id in GRUND) r[id] = ctx.options[id] ?? GRUND[id]; const copies = r.karten === '104' && n > 4 ? 2 : 1;
      const deck = kit.buildDeck({ ...ctx.manifest.deck, copies, jokers: r.joker === 'ohne' ? 0 : 2 }).filter((c) => r.karten !== '32' || isJoker(c) || '789TJQKA'.includes(rank(c)));
      kit.shuffle(deck, ctx.rng).forEach((c, i) => hands[(ctx.dealer + 1 + i) % n].push(c));
      ctx.emit({ type: 'deal' });
      const order = ctx.carry?.order?.length === n ? ctx.carry.order : null;
      const state = {
        phase: 'spiel', hands: hands.map(sorted), turn: null, top: null, pile: [], passed: hands.map(() => false), order: [],
        rang: order ? hands.map((_, s) => order.indexOf(s)) : null, serie: order ? ctx.carry.serie || 1 : 0, umgedreht: false, vier, anfang, wieder: passen === 'wieder',
        regeln: r, schlicht: Object.keys(GRUND).every((id) => ['tauschzahl', 'rueckgabe', 'kreuzdrei'].includes(id) || r[id] === GRUND[id] || (id === 'karten' && copies === 1 && r.karten === '104')),   // schlicht: Die schnelle Vorausschau der KI genügt
        kurz: false, sperre: null, haufen: 0, wisch: false, aus: false, muss: null, gabe: null, unten: [], weg: null,
        tausch: [], wahl: hands.map(() => []), neu: hands.map(() => []), known: hands.map(() => ({})),
      };
      if (order && tausch) {
        state.tausch = swaps(order, r.tauschzahl).map(([von, an, k]) => ({ von, an, karten: state.hands[von].slice(-k), fertig: false }));
        state.phase = 'abgabe';
      } else start(state);
      return state;
    },

    turn: (state) => (state.phase === 'spiel' ? state.turn : state.phase === 'geben' ? state.tausch.filter((t) => !t.fertig).map((t) => t.an) : state.phase === 'gabe' ? state.gabe.seat : null),

    auto(state) {
      if (state.phase === 'abgabe') return { id: 'nehmen', delay: 2600 };
      if (state.phase === 'raeumen') return { id: 'weg', delay: 1100 };
      if (state.phase === 'spiel' && state.top && !combos(state, state.turn).length) return { id: 'passen', delay: 1000 };   // wer nicht kann, muss nicht drücken
      return null;
    },

    legal(state, seat) {
      if (state.phase === 'geben') {
        const t = state.tausch.find((x) => x.an === seat && !x.fertig); if (!t) return [];
        const wahl = state.wahl[seat]; const k = t.karten.length;
        const list = state.hands[seat].filter((c) => wahl.length < k || wahl.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: wahl.includes(card) }));
        if (wahl.length === k) list.push({ id: 'geben', label: k === 1 ? { de: 'Karte abgeben', en: 'Give card' } : { de: 'Karten abgeben', en: 'Give cards' }, tone: 'gold' });
        return list;
      }
      if (state.phase === 'gabe') {
        if (seat !== state.gabe.seat) return []; const wahl = state.wahl[seat]; const k = state.gabe.n;
        const list = state.hands[seat].filter((c) => wahl.length < k || wahl.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: wahl.includes(card) }));
        if (wahl.length === k) list.push({ id: 'geben', label: state.gabe.art === 'zehn' ? { de: 'Abwerfen', en: 'Throw away' } : k === 1 ? { de: 'Karte abgeben', en: 'Give card' } : { de: 'Karten abgeben', en: 'Give cards' }, tone: 'gold' });
        return list;
      }
      if (state.phase !== 'spiel' || seat !== state.turn) return [];
      const hand = state.hands[seat]; const list = []; const all = combos(state, seat);
      for (const card of hand) {
        let mine = all.map((m) => (isJoker(card) && m.art === 'satz' && m.i < JOKER && !state.top ? null : withCard(state, seat, m, card))).filter(Boolean);   // zum Eröffnen tippt man die echte Karte an, nicht den Joker
        const long = mine.filter((m) => m.art === 'reihe').sort((a, b) => b.n - a.n); if (long.length) { const sets = mine.filter((m) => m.art !== 'reihe'); const pick = state.top ? long : long.filter((m, k) => k === 0 || m.i === at(card)); mine = pick[0].n > (sets[0]?.n || 0) ? [...pick, ...sets] : [...sets, ...pick]; }
        for (const m of mine) {
          const { n, cards } = m; const name = nameOf(state, m); const id = m.art === 'reihe' ? `reihe:${card}:${m.i}:${n}` : isJoker(card) && m.i < JOKER ? `leg:${card}:${n}:${m.i}` : `leg:${card}:${n}`;
          if (list.some((a) => a.id === id)) continue;                               // ein Joker passt in Reihen mehrerer Farben
          list.push({ id, card, ...(n > 1 ? { cards } : {}), label: m.art === 'satz' && n >= 4 && state.vier === 'revolution' ? { de: `${name.de}: Revolution!`, en: `${name.en}: revolution!` } : name, tone: list.some((a) => a.card === card) ? 'blue' : 'gold', hidden: true, pace: 1.1 });
        }
      }
      if (state.top) list.push({ id: 'passen', label: { de: 'Passen', en: 'Pass' }, tone: 'muted', pace: 0.9 });
      return list;
    },

    apply(state, seat, id, ctx) {
      const [verb, card, n, extra] = id.split(':');
      if (verb === 'nehmen') {
        for (const t of state.tausch) {
          state.hands[t.von] = state.hands[t.von].filter((c) => !t.karten.includes(c)); state.hands[t.an] = sorted([...state.hands[t.an], ...t.karten]); state.neu[t.an] = t.karten.slice();
          for (const c of t.karten) state.known[t.von][c] = t.an;
        }
        state.phase = 'geben'; ctx.emit({ type: 'flip' });
        if (rules(state).rueckgabe === 'niedrigste') {                                 // Zurück gehen immer die niedrigsten Karten, da gibt es nichts zu wählen
          for (const t of state.tausch) giveBack(state, t, state.hands[t.an].slice(0, t.karten.length)); start(state);
        }
      } else if (verb === 'wahl') state.wahl[seat] = state.wahl[seat].includes(card) ? state.wahl[seat].filter((c) => c !== card) : [...state.wahl[seat], card];
      else if (verb === 'geben' && state.phase === 'gabe') hand7(state, state.wahl[seat], ctx);
      else if (verb === 'geben') {
        const t = state.tausch.find((x) => x.an === seat && !x.fertig); giveBack(state, t, state.wahl[seat]); state.neu[seat] = [];
        if (state.tausch.every((x) => x.fertig)) start(state);
      } else if (verb === 'weg') { lead(state, nextLead(state)); ctx.emit({ type: 'sound', name: 'sweep' }); }
      else if (verb === 'passen') { state.passed[state.turn] = true; advance(state); ctx.emit({ type: 'sound', name: 'pass' }); } else {
        const all = combos(state, seat); const m = verb === 'reihe' ? all.find((x) => x.art === 'reihe' && x.i === +n && x.n === +extra && withCard(state, seat, x, card)) : all.find((x) => x.art === 'satz' && x.n === +n && x.i === (extra === undefined ? at(card) : +extra));
        put(state, seat, withCard(state, seat, m, card), ctx);
      }
    },

    explain(state, seat, id) {
      const [verb, card, n, extra] = id.split(':'); const hand = state.hands[seat]; const size = verb === 'reihe' ? +extra : +n;
      if (verb === 'wahl') return state.wahl[seat].includes(card) ? { de: 'die behältst du besser', en: 'you had better keep that one' } : { de: 'niedrig und leicht zu entbehren', en: 'low and easy to spare' };
      if (verb === 'geben') return { de: 'die brauchst du nicht', en: 'you do not need these' };
      if (verb === 'passen') return { de: 'heb dir deine guten Karten für später auf', en: 'save your good cards for later' };
      const i = verb === 'leg' && extra !== undefined ? +extra : at(card); const same = hand.filter((c) => at(c) === i).length; const rule = rules(state);
      if (size === hand.length) return { de: 'damit bist du fertig', en: 'that finishes your hand' };
      if (verb === 'reihe') return { de: `so wirst du ${COUNT.de[size] || size} Karten auf einmal los`, en: `that gets rid of ${COUNT.en[size] || size} cards at once` };
      if ((i === EIGHT && (rule.raeumt === 'acht' || rule.raeumt === 'beide')) || (i === best(state) && (rule.raeumt === 'zwei' || rule.raeumt === 'beide'))) return { de: 'das räumt ab, und du machst weiter', en: 'that clears the pile and you go on' };
      if (state.top && rule.gleich === 'aussetzen' && i === target(state).i && size === target(state).n) return { de: 'gleich hoch, also setzt der Nächste aus', en: 'the same rank, so the next player is skipped' };
      if (size >= 4 && state.vier === 'raeumen') return { de: 'vier Gleiche räumen ab, und du machst weiter', en: 'four of a kind clears the pile and you go on' };
      if (hi(state, i) >= 11) return { de: 'damit holst du dir wahrscheinlich den nächsten Anfang', en: 'this will probably win you the next lead' };
      if (!state.top) return size > 1 ? { de: `so wirst du ${COUNT.de[n]} Karten auf einmal los`, en: `that gets rid of ${COUNT.en[n]} cards at once` } : { de: 'niedrige Karten wirst du nur am Anfang los', en: 'low cards only go when you lead' };
      return size < same ? { de: 'das reißt zwar etwas auseinander, lohnt sich hier aber', en: 'it breaks up a group, but it is worth it here' } : { de: 'das ist gerade hoch genug', en: 'that is just high enough' };
    },

    view(state, seat) {
      const { phase, top, hands, order, rang } = state; const n = hands.length; const over = phase === 'ende';
      const give = phase === 'abgabe' ? state.tausch.find((t) => t.von === seat)?.karten || [] : [];
      const mine = (c) => (give.includes(c) ? { mark: { de: 'weg', en: 'gone' } } : (state.neu[seat] || []).includes(c) ? { mark: { de: 'neu', en: 'new' } } : {});
      const row = (h) => (state.umgedreht ? [...h.filter((c) => !isJoker(c)).reverse(), ...h.filter(isJoker)] : h);   // immer von niedrig nach hoch
      const zones = hands.map((h, s) => ({ id: `hand${s}`, kind: 'hand', owner: s, cards: s === seat ? row(h).map((c) => show(c, mine(c))) : over ? h.map((c) => show(c)) : hide(h.length, `h${s}-`) }));
      if (top) {
        zones.push({ id: 'alt', kind: 'stack', count: state.pile.length, cards: state.pile.slice(-1).map((c) => show(c, { dim: true })), label: state.pile.length ? { de: 'Stapel', en: 'Pile' } : undefined });
        const t = nameOf(state, { ...target(state), cards: top.cards });
        zones.push({ id: 'oben', kind: 'row', cards: top.cards.map((c) => show(c, { by: top.seat })), label: top.seat === seat ? { de: `Du: ${t.de}`, en: `You: ${t.en}` } : { de: `{s${top.seat}}: ${t.de}`, en: `{s${top.seat}}: ${t.en}` } });
      }
      const seats = hands.map((h, s) => {
        const badges = []; const place = order.indexOf(s);
        const low = (state.unten || []).indexOf(s);
        if (low >= 0 && !over) badges.push({ text: { de: `${n - low}. ${title(n - 1 - low, n).de}`, en: `${n - low}. ${title(n - 1 - low, n).en}` }, tone: 'red' });
        else if (place >= 0) badges.push({ text: { de: `${place + 1}. ${title(place, n).de}`, en: `${place + 1}. ${title(place, n).en}` }, tone: place === 0 ? 'gold' : place === n - 1 ? 'red' : 'green' });
        else if (state.passed[s] && phase !== 'ende') badges.push({ text: { de: 'passt', en: 'passed' }, tone: 'muted' });
        else if (rang && !order.length) badges.push({ text: title(rang[s], n), tone: rang[s] === 0 ? 'gold' : 'blue' });
        return { cards: h.length, badges };
      });
      const facts = [];
      if (state.umgedreht) facts.push({ label: { de: 'Revolution', en: 'Revolution' }, value: { de: '3 schlägt 2', en: '3 beats 2' } });
      if (state.kurz) facts.push({ label: { de: 'Bube', en: 'Jack' }, value: { de: 'niedrig schlägt hoch', en: 'low beats high' } });
      if (state.sperre) { const names = (lang) => [...new Set(state.sperre)].map((x) => SUIT_NAMES[x][lang]).join(' + '); facts.push({ label: { de: 'Farbzwang', en: 'Suit lock' }, value: { de: names('de'), en: names('en') }, ...(new Set(state.sperre).size === 1 ? { icon: state.sperre[0] } : {}) }); }
      if (order.length) facts.push({ label: { de: 'Präsident', en: 'President' }, seat: order[0] });
      const left = inside(state).length; if (order.length && !over) facts.push({ label: { de: 'Noch dabei', en: 'Still in' }, value: String(left) });
      return { phase, prompt: prompt(state, seat), tip: tip(state, seat), dealer: null, idle: seat >= 0 && !hands[seat].length && !over, counts: true, seats, zones, facts };
    },

    /** Der Erste bekommt so viele Punkte, wie es Mitspieler gibt, jeder weitere einen weniger. */
    result(state) {
      if (state.phase !== 'ende') return null;
      const n = state.hands.length; const points = Array(n).fill(0); state.order.forEach((s, i) => { points[s] = n - 1 - i; });
      const first = state.order[0]; const again = state.rang?.[first] === 0;
      const serie = again ? (state.serie || 1) + 1 : 1; const feats = [state.rang?.[first] === n - 1 && 'aufstieg', serie >= 3 && 'dreimal', serie >= 5 && 'fuenfmal', state.vorsprung > 4 && 'vorsprung'].filter(Boolean); const list = points.map((_, s) => [...(s === first ? feats : []), ...(state.vierer >> s & 1 ? ['vierling'] : [])]);   // besondere Erfolge (paket.json, feats)
      return {
        points, winners: [first], aside: state.order.slice(1, -1), carry: { order: state.order, serie }, ...(list.some((f) => f.length) ? { feats: list } : {}),
        heads: points.map((p) => { const t = title(n - 1 - p, n); return { de: `Du bist ${t.de}`, en: `You finish as ${t.en}` }; }),
        title: again ? { de: `Weiter Präsident: {s${first}}`, en: `Still President: {s${first}}` } : { de: `Präsident: {s${first}}`, en: `President: {s${first}}` },
        lines: state.order.map((s, i) => ({ label: { de: `${i + 1}. {s${s}}`, en: `${i + 1}. {s${s}}` }, value: title(i, n) })),
        notes: state.weg ? [{ de: `Gestürzt: {s${state.weg.seat}} war Präsident und fällt ganz nach unten.`, en: `Overthrown: {s${state.weg.seat}} was President and drops to the very bottom.` }] : state.rang && state.rang[first] === n - 1 ? [{ de: 'Vom Bettler zum Präsidenten: Das gelingt nicht oft.', en: 'From beggar to President: that does not happen often.' }] : [],
      };
    },

    /** Fremde Blätter neu mischen. Wer getauscht hat, weiß noch, welche Karten er weggegeben hat. */
    determinize(state, seat, rng) {
      const s = kit.clone(state); const known = s.known[seat] || {}; const others = s.hands.map((_, i) => i).filter((i) => i !== seat);
      const keep = others.map((i) => s.hands[i].filter((c) => known[c] === i)); const away = s.weg && s.weg.seat !== seat ? s.weg.cards : []; const pool = kit.shuffle([...others.flatMap((i, k) => s.hands[i].filter((c) => !keep[k].includes(c))), ...away], rng);
      others.forEach((i, k) => { const size = s.hands[i].length; s.hands[i] = sorted([...keep[k], ...pool.splice(0, size - keep[k].length)]); s.neu[i] = []; s.wahl[i] = []; s.known[i] = {}; });
      if (away.length) s.weg.cards = pool;
      if (s.phase === 'abgabe') for (const t of s.tausch) if (t.von !== seat) t.karten = s.hands[t.von].slice(-t.karten.length);
      return s;
    },
  };
};
