/*
 * Präsident (Bettler, Kapitalismus). Wer zuerst alle Karten los ist, wird Präsident und
 * bekommt in der nächsten Runde vom Letzten dessen beste Karten.
 *
 * state.phase:  abgabe → der Letzte gibt seine besten Karten her (automatisch, mit Pause)
 *               geben  → Präsident und Vize suchen aus, was sie zurückgeben (gleichzeitig)
 *               spiel  → state.turn legt mehr oder passt
 *               raeumen → niemand kommt darüber, der Stapel geht weg (automatisch)
 *               ende
 * state.top = { seat, cards } ist das, was zu schlagen ist, pile alles darunter. rang[sitz] = Platz der letzten Runde.
 */
export default (kit) => {
  const { rank, suit, show, hide } = kit;
  const ORDER = '3456789TJQKA2';                      // die Zwei ist am höchsten
  const WORDS = {
    2: ['Zwei', 'Zweien', 'two', 'twos'], 3: ['Drei', 'Dreien', 'three', 'threes'], 4: ['Vier', 'Vieren', 'four', 'fours'], 5: ['Fünf', 'Fünfen', 'five', 'fives'],
    6: ['Sechs', 'Sechsen', 'six', 'sixes'], 7: ['Sieben', 'Siebenen', 'seven', 'sevens'], 8: ['Acht', 'Achten', 'eight', 'eights'], 9: ['Neun', 'Neunen', 'nine', 'nines'],
    T: ['Zehn', 'Zehnen', 'ten', 'tens'], J: ['Bube', 'Buben', 'jack', 'jacks'], Q: ['Dame', 'Damen', 'queen', 'queens'], K: ['König', 'Könige', 'king', 'kings'], A: ['Ass', 'Asse', 'ace', 'aces'],
  };
  const COUNT = { de: ['', 'ein', 'zwei', 'drei', 'vier'], en: ['', 'one', 'two', 'three', 'four'] };
  const up = (text) => text[0].toUpperCase() + text.slice(1);
  /** „Zwei Könige“, „Ein König“, „Eine Drei“ */
  const many = (n, r) => (n === 1 ? { de: `${'JKA'.includes(r) ? 'Ein' : 'Eine'} ${WORDS[r][0]}`, en: `${'8A'.includes(r) ? 'An' : 'A'} ${WORDS[r][2]}` } : { de: `${up(COUNT.de[n])} ${WORDS[r][1]}`, en: `${up(COUNT.en[n])} ${WORDS[r][3]}` });

  const height = (state, r) => (state.umgedreht ? 12 - ORDER.indexOf(r) : ORDER.indexOf(r));
  const sorted = (hand) => hand.slice().sort((a, b) => ORDER.indexOf(rank(a)) - ORDER.indexOf(rank(b)) || (suit(a) < suit(b) ? -1 : 1));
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
  const swaps = (order) => { const n = order.length; return [[order[n - 1], order[0], 2], ...(n > 3 ? [[order[n - 2], order[1], 1]] : [])]; };

  /* ------------------------------------------------------- Kombinationen */
  /** Alle Kombinationen, die seat jetzt legen darf, je Wert und Anzahl eine: [{ r, n }]. */
  function plays(state, seat) {
    const count = {}; for (const c of state.hands[seat]) count[rank(c)] = (count[rank(c)] || 0) + 1;
    const out = []; const { top } = state; const need = top?.cards.length; const beat = top && height(state, rank(top.cards[0]));
    for (const r of ORDER) {
      const c = count[r]; if (!c) continue;
      if (!top) for (let n = c; n > 0; n--) out.push({ r, n });
      else if (state.vier === 'raeumen' && c === 4) {                                       // der Vierling zuerst: Er schlägt alles
        out.push({ r, n: 4 }); if (need < 4 && height(state, r) > beat) out.push({ r, n: need });
      } else if (c >= need && height(state, r) > beat) out.push({ r, n: need });
    }
    return out;
  }
  /** Die Karten zu einer Kombination: die angetippte zuerst, dann weitere desselben Werts. */
  const pickCards = (hand, card, n) => [card, ...hand.filter((c) => c !== card && rank(c) === rank(card))].slice(0, n);

  /* ------------------------------------------------------------ Ablauf */
  function lead(state, seat) { state.phase = 'spiel'; state.top = null; state.pile = []; state.passed = state.hands.map(() => false); state.turn = seat; }

  /** Nach einem Zug: Wer kommt jetzt? Kommt der Stapel wieder bei dem an, der ihn hält, wird abgeräumt. */
  function advance(state) {
    const next = after(state, state.turn, (s) => s === state.top.seat || (state.hands[s].length && !state.passed[s]));
    if (next === state.top.seat) { state.phase = 'raeumen'; state.turn = null; } else state.turn = next;
  }

  function put(state, seat, cards, ctx) {
    const hand = state.hands[seat] = state.hands[seat].filter((c) => !cards.includes(c)); const r = rank(cards[0]); const n = cards.length;
    if (state.top) state.pile.push(...state.top.cards);
    state.top = { seat, cards }; state.neu[seat] = [];
    if (state.wieder) state.passed = state.passed.map(() => false);
    const bang = n === 4 && state.vier !== 'normal';
    if (!hand.length) {
      state.order.push(seat); const place = state.order.length - 1; const t = title(place, state.hands.length);
      ctx.emit({ type: 'say', sound: 'done', seat, text: place === 0 ? { de: 'Fertig! Ich bin Präsident', en: 'Done! I am President' } : { de: `Fertig! ${t.de}`, en: `Done! ${t.en}` } });
      ctx.emit({ type: 'bonus', seat, text: `+${state.hands.length - 1 - place}` });
    } else if (bang) ctx.emit({ type: 'say', sound: 'double', seat, text: { de: `${many(4, r).de}!`, en: `${many(4, r).en}!` } });
    else if (hand.length === 1) ctx.emit({ type: 'say', sound: 'last', seat, text: { de: 'Letzte Karte!', en: 'Last card!' } });
    if (bang && state.vier === 'revolution') { state.umgedreht = !state.umgedreht; ctx.emit({ type: 'bonus', sound: 'fire', seat, text: { de: 'Revolution!', en: 'Revolution!' } }); }
    const rest = inside(state);
    if (rest.length === 1) { state.order.push(rest[0]); state.phase = 'ende'; state.turn = null; return; }
    if (bang && state.vier === 'raeumen') { state.phase = 'raeumen'; state.turn = null; return; }
    state.turn = seat; advance(state);
  }

  /** Los geht es: beim ersten Mal, wer die niedrigste Karte hat, danach je nach Hausregel. */
  function start(state) {
    if (state.rang) { lead(state, state.anfang === 'praesident' ? state.rang.indexOf(0) : state.rang.indexOf(state.hands.length - 1)); return; }
    lead(state, state.hands.findIndex((h) => h.includes('C3.0')));
  }

  /* ------------------------------------------------------------- Texte */
  function prompt(state, seat) {
    const { phase, turn, top, tausch } = state; const s = (i) => `{s${i}}`;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'abgabe') {
      const t = tausch.find((x) => x.von === seat || x.an === seat);
      if (!t) return { de: 'Die Karten werden getauscht', en: 'Cards are being swapped' };
      const n = t.karten.length;
      if (t.von === seat) return n === 1 ? { de: `${s(t.an)} bekommt deine beste Karte`, en: `${s(t.an)} gets your best card` } : { de: `${s(t.an)} bekommt deine zwei besten Karten`, en: `${s(t.an)} gets your two best cards` };
      return n === 1 ? { de: `${s(t.von)} gibt dir die beste Karte`, en: `${s(t.von)} gives you their best card` } : { de: `${s(t.von)} gibt dir die zwei besten Karten`, en: `${s(t.von)} gives you their two best cards` };
    }
    if (phase === 'geben') {
      const t = tausch.find((x) => x.an === seat && !x.fertig);
      if (t) { const k = t.karten.length; return { de: k === 1 ? `Such eine Karte für ${s(t.von)} aus` : `Such zwei Karten für ${s(t.von)} aus`, en: k === 1 ? `Pick a card for ${s(t.von)}` : `Pick two cards for ${s(t.von)}` }; }
      const who = tausch.find((x) => !x.fertig); return { de: `${s(who.an)} sucht aus, was zurückgeht`, en: `${s(who.an)} is choosing what to give back` };
    }
    const what = top && many(top.cards.length, rank(top.cards[0]));
    if (phase === 'raeumen') {
      const next = nextLead(state); const bomb = top.cards.length === 4 && state.vier === 'raeumen';
      const why = bomb ? { de: `${what.de} räumen ab`, en: `${what.en} clear the pile` } : { de: 'Niemand kommt darüber', en: 'Nobody can beat that' };
      return next === seat ? { de: `${why.de}. Du beginnst neu`, en: `${why.en}. You start afresh` } : { de: `${why.de}. ${s(next)} beginnt neu`, en: `${why.en}. ${s(next)} starts afresh` };
    }
    if (turn !== seat) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (!top) return { de: 'Du beginnst: Leg eine oder mehrere gleiche', en: 'You lead: play one card or several of a rank' };
    if (!plays(state, seat).length) return { de: 'Da kommst du nicht drüber', en: 'You cannot beat that' };
    const kind = { de: ['', 'Höher als', 'Ein Paar höher als', 'Einen Drilling höher als', 'Vier höher als'][top.cards.length], en: ['', 'Higher than', 'A pair higher than', 'Three higher than', 'Four higher than'][top.cards.length] };
    const r = rank(top.cards[0]); const lower = state.umgedreht;
    return lower ? { de: `${kind.de.replace('höher', 'niedriger').replace('Höher', 'Niedriger')} ${WORDS[r][0]}, oder passen`, en: `${kind.en.replace('higher', 'lower').replace('Higher', 'Lower')} ${WORDS[r][2]}, or pass` } : { de: `${kind.de} ${WORDS[r][0]}, oder passen`, en: `${kind.en} ${WORDS[r][2]}, or pass` };
  }
  const nextLead = (state) => (state.hands[state.top.seat].length ? state.top.seat : after(state, state.top.seat, (s) => state.hands[s].length));

  function tip(state, seat) {
    const { phase, top, turn } = state; const hand = state.hands[seat] || [];
    if (phase === 'geben' && state.tausch.some((x) => x.an === seat && !x.fertig)) return { de: 'Gib niedrige Karten weg, die zu keinem Paar gehören. Die neuen Karten sind markiert.', en: 'Give away low cards that are not part of a pair. The new cards are marked.' };
    if (phase === 'abgabe' && state.anfang === 'bettler' && state.rang[seat] === state.hands.length - 1) return { de: 'Dafür beginnst du gleich und wirst deine niedrigen Karten los.', en: 'In return you lead first and can get rid of your low cards.' };
    if (phase !== 'spiel' || turn !== seat) return null;
    if (state.umgedreht) return { de: 'Revolution! Jetzt ist die Drei am höchsten und die Zwei am niedrigsten.', en: 'Revolution! Threes are now highest and twos lowest.' };
    if (!top) return { de: 'Fang mit niedrigen Karten an und leg gleiche zusammen. Die Drei ist am niedrigsten, die Zwei am höchsten.', en: 'Start low and play equal cards together. Threes are lowest, twos are highest.' };
    if (!plays(state, seat).length) return null;
    if (hand.length > 5 && height(state, rank(top.cards[0])) >= 9) return { de: 'Der Stapel ist schon hoch. Deine besten Karten sind später oft mehr wert.', en: 'The pile is high already. Your best cards are often worth more later.' };
    return state.wieder ? { de: 'Wer passt, darf später trotzdem wieder mitlegen.', en: 'If you pass, you may still join in again later.' } : { de: 'Wer passt, ist raus, bis der Stapel abgeräumt wird.', en: 'If you pass, you are out until the pile is cleared.' };
  }

  return {
    /* Für ai.js: die KI rechnet mit denselben Regeln. */
    plays, height, ORDER,

    setup(ctx) {
      const n = ctx.players; const { tausch, anfang, vier, passen } = ctx.options; const hands = Array.from({ length: n }, () => []);
      kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng).forEach((c, i) => hands[(ctx.dealer + 1 + i) % n].push(c));
      ctx.emit({ type: 'deal' });
      const order = ctx.carry?.order?.length === n ? ctx.carry.order : null;
      const state = {
        phase: 'spiel', hands: hands.map(sorted), turn: null, top: null, pile: [], passed: hands.map(() => false), order: [],
        rang: order ? hands.map((_, s) => order.indexOf(s)) : null, serie: order ? ctx.carry.serie || 1 : 0, umgedreht: false, vier, anfang, wieder: passen === 'wieder',
        tausch: [], wahl: hands.map(() => []), neu: hands.map(() => []), known: hands.map(() => ({})),
      };
      if (order && tausch) {
        state.tausch = swaps(order).map(([von, an, k]) => ({ von, an, karten: state.hands[von].slice(-k), fertig: false }));
        state.phase = 'abgabe';
      } else start(state);
      return state;
    },

    turn: (state) => (state.phase === 'spiel' ? state.turn : state.phase === 'geben' ? state.tausch.filter((t) => !t.fertig).map((t) => t.an) : null),

    auto(state) {
      if (state.phase === 'abgabe') return { id: 'nehmen', delay: 2600 };
      if (state.phase === 'raeumen') return { id: 'weg', delay: 1100 };
      if (state.phase === 'spiel' && state.top && !plays(state, state.turn).length) return { id: 'passen', delay: 1000 };   // wer nicht kann, muss nicht drücken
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
      if (state.phase !== 'spiel' || seat !== state.turn) return [];
      const hand = state.hands[seat]; const list = []; const all = plays(state, seat);
      for (const card of hand) for (const { r, n } of all) {
        if (r !== rank(card)) continue; const cards = pickCards(hand, card, n);
        list.push({ id: `leg:${card}:${n}`, card, ...(n > 1 ? { cards } : {}), label: n === 4 && state.vier === 'revolution' ? { de: `${many(4, r).de}: Revolution!`, en: `${many(4, r).en}: revolution!` } : many(n, r), tone: list.some((a) => a.card === card) ? 'blue' : 'gold', hidden: true, pace: 1.1 });
      }
      if (state.top) list.push({ id: 'passen', label: { de: 'Passen', en: 'Pass' }, tone: 'muted', pace: 0.9 });
      return list;
    },

    apply(state, seat, id, ctx) {
      const [verb, card, n] = id.split(':');
      if (verb === 'nehmen') {
        for (const t of state.tausch) {
          state.hands[t.von] = state.hands[t.von].filter((c) => !t.karten.includes(c)); state.hands[t.an] = sorted([...state.hands[t.an], ...t.karten]); state.neu[t.an] = t.karten.slice();
          for (const c of t.karten) state.known[t.von][c] = t.an;
        }
        state.phase = 'geben'; ctx.emit({ type: 'flip' });
      } else if (verb === 'wahl') state.wahl[seat] = state.wahl[seat].includes(card) ? state.wahl[seat].filter((c) => c !== card) : [...state.wahl[seat], card];
      else if (verb === 'geben') {
        const t = state.tausch.find((x) => x.an === seat && !x.fertig); const back = state.wahl[seat]; t.fertig = true; state.wahl[seat] = [];
        state.hands[seat] = state.hands[seat].filter((c) => !back.includes(c)); state.hands[t.von] = sorted([...state.hands[t.von], ...back]); state.neu[t.von] = back.slice(); state.neu[seat] = [];
        for (const c of back) { delete state.known[t.von][c]; state.known[seat][c] = t.von; }
        if (state.tausch.every((x) => x.fertig)) start(state);
      } else if (verb === 'weg') { lead(state, nextLead(state)); ctx.emit({ type: 'sound', name: 'sweep' }); }
      else if (verb === 'passen') { state.passed[state.turn] = true; advance(state); ctx.emit({ type: 'sound', name: 'pass' }); } else put(state, seat, pickCards(state.hands[seat], card, +n), ctx);
    },

    explain(state, seat, id) {
      const [verb, card, n] = id.split(':'); const hand = state.hands[seat];
      if (verb === 'wahl') return state.wahl[seat].includes(card) ? { de: 'die behältst du besser', en: 'you had better keep that one' } : { de: 'niedrig und leicht zu entbehren', en: 'low and easy to spare' };
      if (verb === 'geben') return { de: 'die brauchst du nicht', en: 'you do not need these' };
      if (verb === 'passen') return { de: 'heb dir deine guten Karten für später auf', en: 'save your good cards for later' };
      const r = rank(card); const same = hand.filter((c) => rank(c) === r).length;
      if (+n === hand.length) return { de: 'damit bist du fertig', en: 'that finishes your hand' };
      if (+n === 4 && state.vier === 'raeumen') return { de: 'vier Gleiche räumen ab, und du machst weiter', en: 'four of a kind clears the pile and you go on' };
      if (height(state, r) >= 11) return { de: 'damit holst du dir wahrscheinlich den nächsten Anfang', en: 'this will probably win you the next lead' };
      if (!state.top) return +n > 1 ? { de: `so wirst du ${COUNT.de[n]} Karten auf einmal los`, en: `that gets rid of ${COUNT.en[n]} cards at once` } : { de: 'niedrige Karten wirst du nur am Anfang los', en: 'low cards only go when you lead' };
      return +n < same ? { de: 'das reißt zwar etwas auseinander, lohnt sich hier aber', en: 'it breaks up a group, but it is worth it here' } : { de: 'das ist gerade hoch genug', en: 'that is just high enough' };
    },

    view(state, seat) {
      const { phase, top, hands, order, rang } = state; const n = hands.length; const over = phase === 'ende';
      const give = phase === 'abgabe' ? state.tausch.find((t) => t.von === seat)?.karten || [] : [];
      const mine = (c) => (give.includes(c) ? { mark: { de: 'weg', en: 'gone' } } : (state.neu[seat] || []).includes(c) ? { mark: { de: 'neu', en: 'new' } } : {});
      const row = (h) => (state.umgedreht ? h.slice().reverse() : h);   // immer von niedrig nach hoch
      const zones = hands.map((h, s) => ({ id: `hand${s}`, kind: 'hand', owner: s, cards: s === seat ? row(h).map((c) => show(c, mine(c))) : over ? h.map((c) => show(c)) : hide(h.length, `h${s}-`) }));
      if (top) {
        zones.push({ id: 'alt', kind: 'stack', count: state.pile.length, cards: state.pile.slice(-1).map((c) => show(c, { dim: true })), label: state.pile.length ? { de: 'Stapel', en: 'Pile' } : undefined });
        const t = many(top.cards.length, rank(top.cards[0]));
        zones.push({ id: 'oben', kind: 'row', cards: top.cards.map((c) => show(c, { by: top.seat })), label: top.seat === seat ? { de: `Du: ${t.de}`, en: `You: ${t.en}` } : { de: `{s${top.seat}}: ${t.de}`, en: `{s${top.seat}}: ${t.en}` } });
      }
      const seats = hands.map((h, s) => {
        const badges = []; const place = order.indexOf(s);
        if (place >= 0) badges.push({ text: { de: `${place + 1}. ${title(place, n).de}`, en: `${place + 1}. ${title(place, n).en}` }, tone: place === 0 ? 'gold' : place === n - 1 ? 'red' : 'green' });
        else if (state.passed[s] && phase !== 'ende') badges.push({ text: { de: 'passt', en: 'passed' }, tone: 'muted' });
        else if (rang && !order.length) badges.push({ text: title(rang[s], n), tone: rang[s] === 0 ? 'gold' : 'blue' });
        return { cards: h.length, badges };
      });
      const facts = [];
      if (state.umgedreht) facts.push({ label: { de: 'Revolution', en: 'Revolution' }, value: { de: '3 schlägt 2', en: '3 beats 2' } });
      if (order.length) facts.push({ label: { de: 'Präsident', en: 'President' }, seat: order[0] });
      const left = inside(state).length; if (order.length && !over) facts.push({ label: { de: 'Noch dabei', en: 'Still in' }, value: String(left) });
      return { phase, prompt: prompt(state, seat), tip: tip(state, seat), dealer: null, idle: seat >= 0 && !hands[seat].length && !over, counts: true, seats, zones, facts };
    },

    /** Der Erste bekommt so viele Punkte, wie es Mitspieler gibt, jeder weitere einen weniger. */
    result(state) {
      if (state.phase !== 'ende') return null;
      const n = state.hands.length; const points = Array(n).fill(0); state.order.forEach((s, i) => { points[s] = n - 1 - i; });
      const first = state.order[0]; const again = state.rang?.[first] === 0;
      const serie = again ? (state.serie || 1) + 1 : 1; const feats = [state.rang?.[first] === n - 1 && 'aufstieg', serie >= 3 && 'dreimal', serie >= 5 && 'fuenfmal'].filter(Boolean);   // besondere Erfolge (paket.json, feats)
      return {
        points, winners: [first], aside: state.order.slice(1, -1), carry: { order: state.order, serie }, ...(feats.length ? { feats: points.map((_, s) => (s === first ? feats : [])) } : {}),
        heads: points.map((p) => { const t = title(n - 1 - p, n); return { de: `Du bist ${t.de}`, en: `You finish as ${t.en}` }; }),
        title: again ? { de: `Weiter Präsident: {s${first}}`, en: `Still President: {s${first}}` } : { de: `Präsident: {s${first}}`, en: `President: {s${first}}` },
        lines: state.order.map((s, i) => ({ label: { de: `${i + 1}. {s${s}}`, en: `${i + 1}. {s${s}}` }, value: title(i, n) })),
        notes: state.rang && state.rang[first] === n - 1 ? [{ de: 'Vom Bettler zum Präsidenten: Das gelingt nicht oft.', en: 'From beggar to President: that does not happen often.' }] : [],
      };
    },

    /** Fremde Blätter neu mischen. Wer getauscht hat, weiß noch, welche Karten er weggegeben hat. */
    determinize(state, seat, rng) {
      const s = kit.clone(state); const known = s.known[seat] || {}; const others = s.hands.map((_, i) => i).filter((i) => i !== seat);
      const keep = others.map((i) => s.hands[i].filter((c) => known[c] === i)); const pool = kit.shuffle(others.flatMap((i, k) => s.hands[i].filter((c) => !keep[k].includes(c))), rng);
      others.forEach((i, k) => { const size = s.hands[i].length; s.hands[i] = sorted([...keep[k], ...pool.splice(0, size - keep[k].length)]); s.neu[i] = []; s.wahl[i] = []; s.known[i] = {}; });
      if (s.phase === 'abgabe') for (const t of s.tausch) if (t.von !== seat) t.karten = s.hands[t.von].slice(-t.karten.length);
      return s;
    },
  };
};
