/*
 * Hearts (Black Lady). Jeder Stich mit Herz oder der Pik-Dame kostet Strafpunkte, nur wer alle holt, geht leer aus.
 *
 * state.phase:  geben  → alle suchen gleichzeitig Karten zum Weitergeben aus
 *               melden → Hausregel: alle dürfen Karten offen anmelden, die dann doppelt zählen
 *               start  → kurze Pause, dann fällt die niedrigste Kreuz-Karte von selbst
 *               spiel  → state.turn legt eine Karte
 *               stich  → der Stich wird eingesammelt (automatisch)
 *               mond   → Hausregel: Wer durchmarschiert ist, sucht sich aus, was es bringt
 *               ende
 * Strafpunkte stehen im Zustand als positive Zahlen. Erst result() macht ein Minus daraus (manifest.penalty).
 * Mit zwei Kartenspielen (state.decks) heben sich gleiche Karten im selben Stich auf. Bleibt niemand übrig,
 * liegen die Karten in state.liegt und gehen an den nächsten Stich. state.rest ist der verdeckte Rest vom Geben.
 */
export default (kit) => {
  const { rank, suit, face, show, hide } = kit;
  const RANKS = '23456789TJQKA'; const height = (c) => RANKS.indexOf(rank(c));
  const SPARE = [...'234'].flatMap((r) => [...'DCS'].map((x) => x + r));   // in dieser Reihenfolge fallen Karten weg, damit alle gleich viele haben
  const SUIT = { C: { de: 'Kreuz', en: 'clubs' }, S: { de: 'Pik', en: 'spades' }, H: { de: 'Herz', en: 'hearts' }, D: { de: 'Karo', en: 'diamonds' } };
  const ORDER = 'DCSH';                                            // Herz liegt rechts, Rot und Schwarz wechseln sich ab
  const sorted = (hand) => hand.slice().sort((a, b) => ORDER.indexOf(suit(a)) - ORDER.indexOf(suit(b)) || height(a) - height(b));
  const s = (i) => `{s${i}}`; const minus = (n) => String(n).replace('-', '−');

  /** Die teure schwarze Karte: Pik-Dame, nach Hausregel der Pik-Bube oder keine. */
  const black = (rules) => (rules.damen === 'keine' ? null : rules.damen === 'bube' ? 'SJ' : 'SQ');
  const isBlack = (rules, c) => face(c) === black(rules);
  const BLACK = { SQ: { de: 'Pik-Dame', en: 'queen of spades', die: 'die Pik-Dame', Die: 'Die Pik-Dame' }, SJ: { de: 'Pik-Bube', en: 'jack of spades', die: 'den Pik-Buben', Die: 'Der Pik-Bube' } };
  const dark = (rules) => BLACK[black(rules)];
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  /** Diese Karte bringt zehn Punkte zurück, diese verdoppelt alles, was man geholt hat. */
  const bonus = (rules) => (rules.karobube === 'zehn' ? 'DT' : rules.karobube ? 'DJ' : null);
  const TEN = 'CT';
  const special = (rules, c) => face(c) === bonus(rules) || (!!rules.kreuzzehn && face(c) === TEN);

  /** Strafpunkte einer Karte. Karo-Bube und Kreuz-Zehn zählen hier nicht, sie werden erst am Schluss verrechnet. */
  function cost(rules, c) {
    const f = face(c); const dear = rules.wert ? 25 : 13;
    if (f === black(rules)) return rules.wert ? 25 : f === 'SJ' ? 10 : 13;
    if (f[0] === 'H') return f === 'HQ' && rules.damen === 'herz' ? dear : rules.wert ? height(c) + 2 : 1;
    return rules.maria && f === 'SK' ? 10 : rules.maria && f === 'SA' ? 7 : 0;
  }
  /** Dasselbe mit offen angemeldeten Karten: Das Herz-Ass verdoppelt jedes Herz, die schwarze Karte sich selbst. */
  function worth(state, c) {
    const n = cost(state.rules, c); const up = state.doppelt; if (!n || !up?.length) return n;
    return suit(c) === 'H' ? (up.some((x) => face(x) === 'HA') ? 2 * n : n) : up.includes(c) ? 2 * n : n;
  }
  const PAINFUL = ['SJ', 'SQ', 'SK', 'SA', ...[...RANKS].map((r) => `H${r}`)];
  const total = (state) => kit.sum(PAINFUL, (f) => { let n = 0; for (let k = 0; k < (state.decks || 1); k++) n += worth(state, `${f}.${k}`); return n; });
  const taken = (state, seat) => kit.sum(state.won[seat], (c) => worth(state, c));
  /** Karten, die man offen anmelden darf. */
  const showable = (rules, c) => isBlack(rules, c) || face(c) === 'HA' || special(rules, c);
  const side = (state, i) => (state.teams ? state.teams[i] : i);

  /** An wen geht es in dieser Runde? 0 heißt: gar nicht. */
  function distance(n, round, how) {
    if (how === 'nie') return 0; if (['links', 'streuen', 'mitte'].includes(how)) return 1; if (how === 'rechts') return n - 1; if (how === 'gegenueber') return n >> 1;
    const ring = []; for (let d = 1; d <= n - d; d++) { ring.push(d); if (n - d !== d) ring.push(n - d); } if (how !== 'immer') ring.push(0);   // erst die Nachbarn, dann immer weiter weg
    return ring[(round - 1) % ring.length];
  }
  /** Wer bekommt die k-te ausgesuchte Karte von seat? */
  const target = (state, seat, k) => { const n = state.hands.length; return state.wie === 'streuen' ? (seat + 1 + (k % (n - 1))) % n : (seat + state.weit) % n; };
  const many = (state) => state.zahl || 3;                          // so viele Karten gehen weiter

  /** Offen angemeldete Karten dürfen nicht in den ersten Stich ihrer Farbe, solange noch eine andere da ist. */
  function covered(state, list) {
    if (!state.doppelt?.length) return list;
    const out = list.filter((c) => !state.doppelt.includes(c) || state.led?.[suit(c)] || !state.hands.some((h) => h.includes(c) && h.some((x) => suit(x) === suit(c) && !state.doppelt.includes(x))));
    return out.length ? out : list;
  }
  /** Die Karte, die gerade gewinnt. Mit zwei Kartenspielen kann das keine sein. */
  function ahead(state, trick) {
    const led = suit(trick[0].card); let list = trick.filter((t) => suit(t.card) === led); const how = state.decks > 1 ? state.rules.gleich || 'aufheben' : 'erste';
    if (how === 'aufheben') list = list.filter((t) => list.filter((x) => face(x.card) === face(t.card)).length === 1);
    let best = null; for (const t of list) if (!best || height(t.card) > height(best.card) || (how === 'zweite' && height(t.card) === height(best.card))) best = t;
    return best;
  }

  /** Welche Karten darf seat jetzt legen? */
  function playable(state, seat) {
    const hand = state.hands[seat]; const { rules, trick } = state; const clean = (list) => { const x = state.count === 0 && !rules.erster ? list.filter((c) => !cost(rules, c)) : list; return x.length ? x : list; };
    if (trick.length) {
      const led = suit(trick[0].card); const same = covered(state, hand.filter((c) => suit(c) === led)); const list = same.length ? same : clean(hand);
      if (rules.dameweg) { const lady = list.filter((c) => isBlack(rules, c)); const top = ahead(state, trick); if (lady.length && (!same.length || (top && height(top.card) > height(lady[0])))) return lady; }
      return list;
    }
    const list = clean(hand); if (state.broken || rules.offen) return covered(state, list);
    const other = list.filter((c) => suit(c) !== 'H'); return covered(state, other.length ? other : list);
  }

  /**
   * Verteilt Karten zufällig auf Plätze: need[i] Karten für Platz i, may(i, karte) sagt, ob er sie haben kann.
   * Die Karten mit den wenigsten Möglichkeiten kommen zuerst. Geht es nicht auf, geben andere der Reihe nach Karten weiter, bis es passt.
   */
  function spread(cards, need, may, rng) {
    const n = need.length; const left = need.slice(); const out = need.map(() => []);
    const list = kit.shuffle(cards, rng).map((c) => { const who = []; for (let i = 0; i < n; i++) if (may(i, c)) who.push(i); return { c, who }; }).sort((a, b) => a.who.length - b.who.length);
    for (const { c, who } of list) {
      let sum = 0; for (const i of who) sum += left[i];
      if (sum > 0) { let x = rng() * sum; let k = who[who.length - 1]; for (const i of who) { x -= left[i]; if (x < 0 && left[i]) { k = i; break; } } while (!left[k]) k = who[(who.indexOf(k) + 1) % who.length]; out[k].push(c); left[k] -= 1; continue; }
      const from = new Map(who.map((i) => [i, null])); let end = -1;    // alle, die sie haben dürften, sind voll: Gesucht ist die kürzeste Kette von Übergaben zu einem freien Platz
      for (const i of from.keys()) { if (left[i]) { end = i; break; } for (let j = 0; j < n; j++) if (!from.has(j)) { const x = out[i].find((y) => may(j, y)); if (x) from.set(j, { i, x }); } }
      if (end < 0) { const j = left.findIndex((x) => x > 0); out[j].push(c); left[j] -= 1; continue; }
      left[end] -= 1; for (let j = end, step = from.get(j); ; j = step.i, step = from.get(j)) { if (!step) { out[j].push(c); break; } out[step.i].splice(out[step.i].indexOf(step.x), 1); out[j].push(step.x); }
    }
    return out;
  }

  /* ------------------------------------------------------------ Ablauf */
  function begin(state) {
    if (state.rules.melden && !state.gemeldet) { state.phase = 'melden'; state.fertig = state.hands.map(() => false); state.wahl = state.hands.map(() => []); return; }
    state.phase = 'start'; state.turn = state.first ? state.hands.findIndex((h) => h.includes(state.first)) : state.lead;
  }
  /** Alle haben sich entschieden: Die angemeldeten Karten liegen ab jetzt offen. */
  function reveal(state, ctx) {
    state.gemeldet = true; state.doppelt = state.wahl.flat(); state.wahl = state.hands.map(() => []);
    for (const c of state.doppelt) ctx.emit({ type: 'say', sound: 'announce', seat: state.hands.findIndex((h) => h.includes(c)), text: { de: `${kit.cardName(c).de} offen!`, en: `${cap(kit.cardName(c).en)} exposed!` } });
    begin(state);
  }

  function put(state, seat, card, ctx) {
    const { rules, trick } = state; const other = trick.length && suit(card) !== suit(trick[0].card);
    if (other) state.voids[seat][suit(trick[0].card)] = true;
    if (!trick.length && suit(card) === 'H' && !state.broken && !rules.offen) for (const x of 'CSD') state.voids[seat][x] = true;   // hat nur noch Herz
    if (rules.dameweg && trick.length && !isBlack(rules, card)) {   // Hätte er die Pik-Dame, hätte er sie legen müssen
      const top = ahead(state, trick); const under = !other && suit(card) === 'S' && !!black(rules) && top && height(top.card) > RANKS.indexOf(black(rules)[1]) && (state.led?.S || !state.doppelt?.length);
      if ((other && (state.count > 0 || rules.erster)) || under) (state.ohne ||= state.hands.map(() => false))[seat] = true;
    }
    state.hands[seat] = state.hands[seat].filter((c) => c !== card); state.neu[seat] = []; delete state.known[seat][card];
    trick.push({ seat, card }); state.phase = 'spiel';
    if (!state.broken && (suit(card) === 'H' || (rules.dame && isBlack(rules, card)))) { state.broken = true; if (!rules.offen) ctx.emit({ type: 'bonus', seat, sound: 'close', text: { de: 'Herz ist offen', en: 'Hearts are broken' } }); }
    if (isBlack(rules, card)) ctx.emit({ type: 'say', sound: 'double', seat, text: { de: `${dark(rules).Die}!`, en: `The ${dark(rules).en}!` } }); else if (rules.damen === 'herz' && face(card) === 'HQ') ctx.emit({ type: 'say', sound: 'double', seat, text: { de: 'Die Herz-Dame!', en: 'The queen of hearts!' } });
    if (trick.length === state.hands.length) { state.phase = 'stich'; state.turn = null; } else state.turn = (seat + 1) % state.hands.length;
  }

  /** An wen geht der volle Stich? null heißt: Alle Karten der Farbe haben sich aufgehoben. Den letzten Stich nimmt dann, wer ausgespielt hat. */
  function winner(state, trick) { const best = ahead(state, trick); return best ? best.seat : state.hands.some((h) => h.length) ? null : trick[0].seat; }

  function collect(state, ctx) {
    const { rules, trick } = state; const w = winner(state, trick); (state.led ||= {})[suit(trick[0].card)] = true; state.count += 1; state.trick = []; state.phase = 'spiel';
    if (w === null) {
      state.liegt = [...(state.liegt || []), ...trick.map((t) => t.card)]; state.last = { winner: trick[0].seat, cards: trick, none: true }; state.turn = trick[0].seat;
      ctx.emit({ type: 'bonus', seat: trick[0].seat, sound: 'slide', text: { de: 'Alles aufgehoben', en: 'All cancelled' } });
    } else {
      const extra = state.rest || []; const cards = [...(state.liegt || []), ...extra, ...trick.map((t) => t.card)]; const pain = kit.sum(cards, (c) => worth(state, c));
      state.won[w].push(...cards.filter((c) => cost(rules, c) || special(rules, c))); state.tricks[w] += 1; const gift = trick.find((t) => face(t.card) === 'SQ' && side(state, t.seat) !== side(state, w)); if (gift) state.gruss = (state.gruss || 0) | 1 << gift.seat;
      state.last = { winner: w, cards: trick, ...(extra.length ? { extra } : {}) }; state.turn = w; if (state.liegt?.length) state.liegt = []; if (extra.length) state.rest = [];
      ctx.emit({ type: 'trick', seat: w, value: pain, ...(pain ? { text: `+${pain}` } : {}) });
      for (const c of cards.filter((x) => special(rules, x))) ctx.emit({ type: 'bonus', seat: w, text: face(c) === TEN ? { de: `Kreuz-Zehn: alles mal ${state.doppelt?.includes(c) ? 4 : 2}`, en: `Ten of clubs: everything times ${state.doppelt?.includes(c) ? 4 : 2}` } : { de: `${kit.cardName(c).de}: −${state.doppelt?.includes(c) ? 20 : 10}`, en: `${kit.cardName(c).en}: −${state.doppelt?.includes(c) ? 20 : 10}` } });
    }
    const left = [...state.hands.flat(), ...(state.liegt || []), ...(state.rest || [])]; const open = left.some((c) => cost(rules, c) || special(rules, c)); if (open) return;
    const { moon, sun } = shot(state); if (sun && state.hands.some((h) => h.length)) return;                 // Wer bisher jeden Stich hat, darf noch versuchen, wirklich alle zu holen
    state.early = left.length > 0; if (moon >= 0 && rules.durchmarsch === 'wahl') { state.phase = 'mond'; state.turn = moon; } else { state.phase = 'ende'; state.turn = null; }
  }

  /** Durchmarsch: moon ist der Sitz mit allen Strafpunkten, sun heißt, dass er auch jeden Stich hat (Hausregel). */
  function shot(state) {
    const { rules } = state; const all = total(state); const got = state.won.map((_, i) => taken(state, i)); if (!all || rules.durchmarsch === 'nie') return { got, all, moon: -1, sun: false };
    const mine = (i) => state.hands.map((_, k) => k).filter((k) => (rules.partner === 'gemeinsam' ? side(state, k) === side(state, i) : k === i));
    const moon = got.findIndex((n, i) => n && kit.sum(mine(i), (k) => got[k]) === all);
    return { got, all, moon, crew: moon < 0 ? [] : mine(moon), sun: moon >= 0 && !!rules.sonne && state.tricks.every((k, i) => !k || mine(moon).includes(i)) };
  }

  /** Strafpunkte der Runde je Sitz, dazu, ob jemand durchmarschiert ist. In Partnerschaft zählt die Summe für beide. */
  function score(state) {
    const { rules } = state; const seats = state.hands.map((_, i) => i); const { got, all, moon, crew, sun } = shot(state); const both = (own) => seats.map((i) => kit.sum(seats, (k) => (side(state, k) === side(state, i) ? own[k] : 0)));
    if (state.foul != null) { const own = seats.map((i) => (i === state.foul ? all : 0)); return { got: own, own, moon: -1, half: seats.map(() => 0), points: both(own) }; }   // falsch gespielt: alles geht an ihn
    const factor = seats.map((i) => state.won[i].reduce((x, c) => (rules.kreuzzehn && face(c) === TEN ? x * (state.doppelt?.includes(c) ? 4 : 2) : x), 1));
    const less = seats.map((i) => kit.sum(state.won[i], (c) => (face(c) === bonus(rules) ? (state.doppelt?.includes(c) ? 20 : 10) : 0)) * factor[i]);
    let own = got.map((n, i) => n * factor[i] - less[i]);
    if (moon >= 0) {
      const prize = all * (sun ? 2 : 1) * Math.max(...crew.map((i) => factor[i])); const self = (rules.durchmarsch === 'wahl' ? state.mond : rules.durchmarsch) === 'selbst';
      own = seats.map((i) => (self ? (i === moon ? -prize : 0) : side(state, i) !== side(state, moon) && seats.find((k) => side(state, k) === side(state, i)) === i ? prize : 0) - less[i]);   // jede andere Seite bekommt sie einmal
    }
    const sums = both(own); const half = sums.map((p, i) => { const sum = state.sum[i] + p; return rules.genau && state.goal && sum === state.goal ? (rules.genau === 'null' ? sum : sum - Math.floor(state.goal / 2)) : 0; });
    return { got, own, moon, crew, sun, half, points: sums.map((p, i) => p - half[i]) };
  }

  /* ------------------------------------------------------------- Texte */
  const EINE = { de: ['', 'eine Karte', 'zwei Karten', 'drei Karten', 'vier Karten', 'fünf Karten'], en: ['', 'one card', 'two cards', 'three cards', 'four cards', 'five cards'] };
  const NOCH = { de: ['', 'noch eine Karte', 'noch zwei Karten', 'noch drei Karten', 'noch vier Karten'], en: ['', 'one more card', 'two more cards', 'three more cards', 'four more cards'] };
  const PLAETZE = { de: ['', '', 'zwei Plätze', 'drei Plätze', 'vier Plätze'], en: ['', '', 'two seats', 'three seats', 'four seats'] };
  function where(state, seat) {
    const n = state.hands.length; const d = state.weit; const to = (seat + d) % n;
    const dir = d === 1 ? { de: 'nach links', en: 'to the left' } : d === n - 1 ? { de: 'nach rechts', en: 'to the right' } : d * 2 === n ? { de: 'nach gegenüber', en: 'across' } : d * 2 < n ? { de: `${PLAETZE.de[d]} nach links`, en: `${PLAETZE.en[d]} to the left` } : { de: `${PLAETZE.de[n - d]} nach rechts`, en: `${PLAETZE.en[n - d]} to the right` };
    return { to, dir };
  }
  /** Weitergeben: An wen gehen die Karten, wenn nicht alle zu einem gehen? */
  function gifts(state, seat) {
    if (state.wie === 'mitte') return { de: 'alle kommen in die Mitte, werden gemischt und neu verteilt', en: 'they all go to the middle, are shuffled and dealt again' };
    const names = Array.from({ length: many(state) }, (_, k) => s(target(state, seat, k))); return { de: `der Reihe nach für ${names.join(', ')}`, en: `in this order for ${names.join(', ')}` };
  }
  const prizeOf = (state) => { const { all, sun, moon } = shot(state); const tens = kit.sum(state.won[moon] || [], (c) => (state.rules.kreuzzehn && face(c) === TEN ? 1 : 0)); return all * (sun ? 2 : 1) * (tens ? (state.doppelt?.some((c) => face(c) === TEN) ? 4 : 2) : 1); };
  function prompt(state, seat) {
    const { phase, turn, trick, rules } = state;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'geben') {
      const all = many(state); const single = state.wie !== 'streuen' && state.wie !== 'mitte';
      if (seat >= 0 && !state.fertig[seat]) {
        const { to, dir } = where(state, seat); const k = all - state.wahl[seat].length; const word = (l) => (k === all ? EINE : NOCH)[l][k];
        if (!single) { const g = gifts(state, seat); return k ? { de: `Such ${word('de')} aus: ${g.de}`, en: `Pick ${word('en')}: ${g.en}` } : { de: 'Fertig ausgesucht', en: 'All picked' }; }
        return k ? { de: `Such ${word('de')} für ${s(to)} aus (${dir.de})`, en: `Pick ${word('en')} for ${s(to)} (${dir.en})` } : all === 1 ? { de: `Diese Karte geht an ${s(to)}`, en: `This card goes to ${s(to)}` } : { de: `Diese ${EINE.de[all]} gehen an ${s(to)}`, en: `These ${EINE.en[all]} go to ${s(to)}` };
      }
      return { de: 'Die anderen suchen noch Karten aus', en: 'The others are still choosing cards' };
    }
    if (phase === 'melden') return seat < 0 || state.fertig[seat] ? { de: 'Gleich zeigt sich, wer eine Karte offen anmeldet', en: 'We are about to see who exposes a card' } : state.hands[seat].some((c) => showable(rules, c)) ? { de: 'Willst du eine Karte offen anmelden? Sie zählt dann doppelt.', en: 'Do you want to expose a card? It then counts double.' } : { de: 'Du hast keine Karte zum Anmelden', en: 'You have no card to expose' };
    if (phase === 'mond') { const n = prizeOf(state); return turn === seat ? { de: `${n > total(state) && shot(state).sun ? 'Alle Stiche' : 'Durchmarsch'}! Was willst du mit den ${n} Punkten machen?`, en: `${n > total(state) && shot(state).sun ? 'Every trick' : 'You shot the moon'}! What do you do with the ${n} points?` } : { de: `Durchmarsch! ${s(turn)} überlegt, was mit den Punkten passiert.`, en: `${s(turn)} has shot the moon and decides about the points.` }; }
    if (phase === 'start') { if (!state.first) return turn === seat ? { de: 'Du sitzt links vom Geber und spielst aus', en: 'You sit to the left of the dealer and lead' } : { de: `${s(turn)} sitzt links vom Geber und spielt aus`, en: `${s(turn)} sits to the left of the dealer and leads` }; const c = kit.cardName(state.first); return turn === seat ? { de: `Du hast ${artikel(state)} und spielst aus`, en: `You have the ${c.en} and lead` } : { de: `${s(turn)} hat ${artikel(state)} und spielt aus`, en: `${s(turn)} has the ${c.en} and leads` }; }
    if (phase === 'stich') { const w = winner(state, trick); return w === null ? { de: 'Gleiche Karten heben sich auf. Der Stich bleibt liegen.', en: 'Equal cards cancel out. The trick stays on the table.' } : w === seat ? { de: 'Der Stich geht an dich', en: 'You take the trick' } : { de: `Der Stich geht an ${s(w)}`, en: `${s(w)} takes the trick` }; }
    if (turn !== seat) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (!trick.length) return { de: 'Du spielst aus', en: 'You lead' };
    const led = suit(trick[0].card); return state.hands[seat].some((c) => suit(c) === led) ? { de: `Du bist dran: ${SUIT[led].de} bedienen`, en: `Your turn: follow ${SUIT[led].en}` } : { de: `Kein ${SUIT[led].de}: Wirf ab, was du loswerden willst`, en: `No ${SUIT[led].en}: throw off what you want to lose` };
  }
  const artikel = (state) => (rank(state.first) === '2' ? 'die Kreuz-Zwei' : rank(state.first) === '3' ? 'die Kreuz-Drei' : 'die niedrigste Kreuz-Karte');

  /** Hat bisher ein Einziger alle Strafpunkte, gilt „bleib klein“ nicht mehr: Er kann durchmarschieren, die anderen müssen das verhindern. */
  function moonTip(state, seat) {
    const { trick } = state; const who = state.rules.durchmarsch === 'nie' ? -1 : state.won.findIndex((_, i) => taken(state, i) >= total(state) * 0.3); if (who < 0 || state.won.some((_, i) => i !== who && taken(state, i))) return null;
    if (who !== seat) return state.won[who].filter((c) => suit(c) === 'H').length < 4 ? null : { de: `${s(who)} hat bisher alle Strafpunkte. Hol dir einen Stich mit Herz, dann platzt der Durchmarsch.`, en: `${s(who)} has every penalty point so far. Take one trick with a heart to stop the moon shot.` };
    const hand = state.hands[seat]; if (hand.filter((c) => height(c) >= 8).length * 2 < hand.length) return null;                  // mit kleinen Karten wird das nichts
    if (!trick.length) return { de: 'Du hast bisher alle Strafpunkte. Für den Durchmarsch brauchst du auch den Rest: Spiel hohe Karten aus.', en: 'You have every penalty point so far. To shoot the moon you need the rest as well: lead high cards.' };
    if (hand.every((c) => suit(c) === 'H') && suit(trick[0].card) !== 'H') return null;
    return hand.some((c) => suit(c) === suit(trick[0].card)) ? { de: 'Du hast bisher alle Strafpunkte. Für den Durchmarsch musst du jeden Stich mit Strafpunkten gewinnen.', en: 'You have every penalty point so far. To shoot the moon you must win every trick with penalty points.' } : { de: 'Für den Durchmarsch brauchst du Herz und deine hohen Karten noch. Wirf etwas anderes ab.', en: 'You still need your hearts and high cards to shoot the moon. Throw off something else.' };
  }

  function tip(state, seat) {
    const { phase, turn, trick, rules } = state; const hand = state.hands[seat]; if (!hand) return null; const lady = dark(rules); const high = !!lady && isBlack(rules, 'SQ.0');
    if (phase === 'geben' && !state.fertig[seat]) return !lady ? { de: 'Gib hohe Karten weg, vor allem hohe Herzen. Oder werde eine Farbe ganz los.', en: 'Pass high cards, above all high hearts. Or get rid of a whole suit.' } : high ? { de: 'Gib hohe Karten weg: Pik-Dame, Pik-König, Pik-Ass und hohe Herzen. Oder werde eine Farbe ganz los.', en: 'Pass high cards: the queen, king and ace of spades, and high hearts. Or get rid of a whole suit.' } : { de: 'Gib hohe Karten weg: alles ab Pik-Bube und hohe Herzen. Oder werde eine Farbe ganz los.', en: 'Pass high cards: spades from the jack up, and high hearts. Or get rid of a whole suit.' };
    if (phase === 'melden' && !state.fertig[seat]) return hand.some((c) => showable(rules, c)) ? { de: 'Offen anmelden lohnt sich, wenn die Karte wahrscheinlich bei jemand anderem landet. In den ersten Stich ihrer Farbe darf sie nicht.', en: 'Exposing pays if somebody else will probably end up with the card. It may not be played to the first trick of its suit.' } : null;
    if (phase === 'mond' && turn === seat) return { de: 'Willst du, dass die Partie bald endet, gib die Punkte den anderen. Sonst zieh sie dir ab.', en: 'If you want the game to end soon, give the points to the others. Otherwise take them off your own score.' };
    if (phase !== 'spiel' || turn !== seat) return null;
    const moon = moonTip(state, seat); if (moon) return moon;
    const gone = !lady || state.gone.filter((c) => isBlack(rules, c)).length >= (state.decks || 1); const mine = hand.some((c) => isBlack(rules, c));
    if (!trick.length) return !state.broken && !rules.offen ? { de: 'Herz darfst du erst ausspielen, wenn schon eines gefallen ist. Niedrige Karten sind sicher.', en: 'You may not lead hearts until one has been played. Low cards are safe.' } : { de: 'Mit niedrigen Karten gibst du den Stich ab.', en: 'Low cards hand the trick to somebody else.' };
    const led = suit(trick[0].card); const follow = hand.some((c) => suit(c) === led);
    if (!follow) return state.count === 0 && !rules.erster ? { de: `Im ersten Stich sind Herz${lady ? ` und ${lady.de}` : ''} verboten. Wirf eine hohe Karte ab.`, en: `Hearts${lady ? ` and the ${lady.en}` : ''} are not allowed in the first trick. Throw off a high card.` } : mine ? { de: `Gute Gelegenheit, ${lady.die} loszuwerden.`, en: `A good moment to get rid of the ${lady.en}.` } : { de: 'Jetzt darfst du abwerfen. Hohe Herzen gehen zuerst.', en: 'You may throw off now. High hearts go first.' };
    if (state.count === 0 && !rules.erster && !state.rest?.length) return { de: 'Im ersten Stich gibt es keine Strafpunkte. Hohes Kreuz wirst du hier los, musst dann aber vielleicht ausspielen.', en: 'There are no penalty points in the first trick. You can shed a high club here, but may then have to lead.' };
    if (state.count === 0 && state.rest?.length) return { de: 'Wer diesen Stich nimmt, bekommt auch die verdeckten übrigen Karten. Bleib lieber darunter.', en: 'Whoever takes this trick also gets the hidden spare cards. Better stay below.' };
    if (led === 'S' && !gone) return high ? { de: 'Vorsicht mit Pik-Ass und Pik-König: Die Dame ist noch im Spiel.', en: 'Careful with the ace and king of spades: the queen is still out.' } : { de: 'Vorsicht mit hohem Pik: Der Bube ist noch im Spiel.', en: 'Careful with high spades: the jack is still out.' };
    if (state.decks > 1 && rules.gleich === 'aufheben') return { de: 'Die höchste Karte nimmt den Stich. Zwei gleiche heben sich auf und zählen dabei nicht mit.', en: 'The highest card takes the trick. Two equal cards cancel out and do not count for that.' };
    return { de: 'Die höchste Karte der Farbe nimmt den Stich. Bleib möglichst darunter.', en: 'The highest card of the suit takes the trick. Try to stay below it.' };
  }

  /** Warum geht diese Karte gerade nicht? */
  function why(state, seat, ok) {
    const out = {}; const { trick, rules } = state; const hand = state.hands[seat]; const lady = dark(rules); const led = trick.length ? suit(trick[0].card) : null; const follow = !!led && hand.some((x) => suit(x) === led);
    for (const c of hand) {
      if (ok.includes(c)) continue;
      if (follow && suit(c) !== led) out[c] = { de: `Du musst ${SUIT[led].de} bedienen`, en: `You must follow ${SUIT[led].en}` };
      else if (rules.dameweg && ok.every((x) => isBlack(rules, x)) && trick.length) out[c] = { de: `Hausregel: ${lady.Die} muss jetzt weg`, en: `House rule: the ${lady.en} must go now` };
      else if (state.doppelt?.includes(c) && !state.led?.[suit(c)]) out[c] = { de: `Offen angemeldet: nicht in den ersten Stich mit ${SUIT[suit(c)].de}`, en: `Exposed: not in the first trick of ${SUIT[suit(c)].en}` };
      else if (trick.length || (state.count === 0 && !rules.erster && cost(rules, c) && suit(c) !== 'H')) out[c] = { de: 'Im ersten Stich sind Strafpunkte verboten', en: 'No penalty points in the first trick' };
      else out[c] = rules.dame && lady ? { de: `Erst muss ein Herz oder ${lady.Die[0].toLowerCase()}${lady.Die.slice(1)} gefallen sein`, en: `A heart or the ${lady.en} must be played first` } : { de: 'Erst muss ein Herz abgeworfen worden sein', en: 'Somebody has to discard a heart first' };
    }
    return out;
  }

  return {
    /* Für ai.js */
    cost, worth, playable, spread, taken, total, shot, prizeOf, target, black, bonus, showable, RANKS,

    setup(ctx) {
      const n = ctx.players; const o = { ...Object.fromEntries((ctx.manifest.options || []).map((x) => [x.id, x.default])), ...ctx.options }; const hands = Array.from({ length: n }, () => []);
      const decks = o.stapel && n >= o.stapel ? 2 : 1; const deck = kit.buildDeck({ ...ctx.manifest.deck, copies: decks }); const over = deck.length % n; const hidden = o.uebrig === 'stich';
      const low = SPARE.flatMap((f) => Array.from({ length: decks }, (_, k) => `${f}.${k}`)).slice(0, hidden ? 0 : over); const cards = kit.shuffle(deck.filter((c) => !low.includes(c)), ctx.rng);
      const first = o.anspiel === 'links' ? null : cards.filter((c) => suit(c) === 'C').sort((a, b) => height(a) - height(b) || (a < b ? -1 : 1))[0];
      const rest = []; if (hidden) for (let i = cards.length - 1; rest.length < over; i--) if (cards[i] !== first) rest.push(...cards.splice(i, 1));   // die Karte, mit der es losgeht, liegt nie im Rest
      cards.forEach((c, i) => hands[(ctx.dealer + 1 + i) % n].push(c));
      ctx.emit({ type: 'deal' });
      const wert = o.art === 'wert'; const weit = distance(n, ctx.round, o.weitergeben); const { zahl, durchmarsch, sonne, karobube, kreuzzehn, maria, damen, dameweg, offen, dame, erster, genau, gleich, melden } = o; const teams = ctx.teams && o.partner !== 'nein' ? ctx.teams.slice() : null;
      const state = {
        phase: 'geben', hands: hands.map(sorted), turn: null, trick: [], last: null, count: 0, broken: false, early: false, gone: [], first, lead: (ctx.dealer + 1) % n, round: ctx.round, decks, rest, liegt: [], led: {}, doppelt: [], teams,
        rules: { wert, durchmarsch, sonne, karobube, kreuzzehn, maria, damen, dameweg, offen, dame, erster, genau, gleich, melden, partner: teams ? o.partner : 'nein' }, weit, wie: weit && ['streuen', 'mitte'].includes(o.weitergeben) ? o.weitergeben : null, zahl, wahl: hands.map(() => []), fertig: hands.map(() => false), neu: hands.map(() => []),
        won: hands.map(() => []), tricks: hands.map(() => 0), voids: hands.map(() => ({})), known: hands.map(() => ({})), sum: (ctx.totals || hands.map(() => 0)).map((x) => 0 - x), goal: wert ? o.zielwert : ctx.goal || 0,
      };
      if (!state.weit) begin(state);
      return state;
    },

    turn: (state) => (state.phase === 'spiel' || state.phase === 'mond' ? state.turn : state.phase === 'geben' || state.phase === 'melden' ? state.fertig.map((_, i) => i).filter((i) => !state.fertig[i]) : null),

    auto(state) {
      if (state.phase === 'start') return { id: 'start', delay: state.weit ? 2400 : 1500 };
      if (state.phase === 'stich') return { id: 'stich', delay: winner(state, state.trick) === null ? 2000 : 1000 };
      return null;
    },

    legal(state, seat) {
      const { phase, rules } = state;
      if (phase === 'geben') {
        if (state.fertig[seat] !== false) return []; const wahl = state.wahl[seat]; const all = many(state);
        const list = state.hands[seat].filter((c) => wahl.length < all || wahl.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: wahl.includes(card) }));
        if (wahl.length === all) list.push({ id: 'geben', label: all === 1 ? { de: 'Karte weitergeben', en: 'Pass the card' } : { de: 'Karten weitergeben', en: 'Pass the cards' }, tone: 'gold' });
        return list;
      }
      if (phase === 'melden') {
        if (state.fertig[seat] !== false) return []; const wahl = state.wahl[seat]; const can = state.hands[seat].filter((c) => showable(rules, c));
        return [...can.map((card) => ({ id: `zeig:${card}`, card, selected: wahl.includes(card) })), { id: 'fertig', label: !can.length ? { de: 'Weiter', en: 'Continue' } : wahl.length ? { de: 'Offen anmelden', en: 'Expose' } : { de: 'Nichts anmelden', en: 'Expose nothing' }, tone: wahl.length ? 'gold' : 'muted' }];
      }
      if (phase === 'mond') { if (seat !== state.turn) return []; const n = prizeOf(state); return [{ id: 'mond:andere', label: { de: `Die anderen bekommen ${n}`, en: `The others get ${n}` }, tone: 'gold' }, { id: 'mond:selbst', label: { de: `Mir ${n} abziehen`, en: `Take ${n} off my score` }, tone: 'gold' }]; }
      if (phase !== 'spiel' || seat !== state.turn) return [];
      return playable(state, seat).map((card) => ({ id: `play:${card}`, card }));
    },

    apply(state, seat, id, ctx) {
      const [verb, card] = id.split(':');
      if (verb === 'wahl' || verb === 'zeig') state.wahl[seat] = state.wahl[seat].includes(card) ? state.wahl[seat].filter((c) => c !== card) : [...state.wahl[seat], card];
      else if (verb === 'geben') {
        state.fertig[seat] = true; if (!state.fertig.every(Boolean)) return;
        const picked = state.wahl; state.wahl = picked.map(() => []);
        state.hands = state.hands.map((h, i) => h.filter((c) => !picked[i].includes(c)));
        const give = (to, c, from) => { state.hands[to].push(c); state.neu[to].push(c); if (from !== null && from !== to) state.known[to][c] = from; };
        if (state.wie === 'mitte') { const all = kit.shuffle(picked.flat(), ctx.rng); picked.forEach((g, i) => { for (const c of all.splice(0, g.length)) give(i, c, null); }); } else picked.forEach((g, i) => g.forEach((c, k) => give(target(state, i, k), c, i)));
        state.hands = state.hands.map(sorted); ctx.emit({ type: 'sound', name: 'take' }); begin(state);
      } else if (verb === 'fertig') { state.fertig[seat] = true; if (state.fertig.every(Boolean)) reveal(state, ctx); } else if (verb === 'mond') { state.mond = card; ctx.emit({ type: 'say', sound: 'announce', seat, text: card === 'selbst' ? { de: 'Zieh sie mir ab', en: 'Off my score' } : { de: 'Die sind für euch!', en: 'They are all yours!' } }); state.phase = 'ende'; state.turn = null; } else if (verb === 'start') { if (!state.first) { state.phase = 'spiel'; return; } state.gone.push(state.first); put(state, state.turn, state.first, ctx); } else if (verb === 'stich') collect(state, ctx);
      else if (verb === 'play') { state.gone.push(card); put(state, seat, card, ctx); }
    },

    explain(state, seat, id) {
      const [verb, card] = id.split(':'); const { trick, rules } = state; const hand = state.hands[seat]; const same = card ? hand.filter((c) => suit(c) === suit(card)) : []; const name = card && SUIT[suit(card)];
      if (verb === 'geben') return { de: 'die machen am ehesten Ärger', en: 'these are the likeliest to cause trouble' };
      if (verb === 'zeig') return state.wahl[seat].includes(card) ? { de: 'die bekommst du am Ende wohl selbst', en: 'you will probably end up with it yourself' } : face(card) === bonus(rules) ? { de: 'die holst du wahrscheinlich selbst, dann bringt sie doppelt', en: 'you will probably win it yourself, and then it pays double' } : { de: 'sie landet wahrscheinlich bei jemand anderem', en: 'somebody else will probably end up with it' };
      if (verb === 'fertig') return state.wahl[seat].length ? { de: 'doppelt trifft es wahrscheinlich die anderen', en: 'doubled, it will probably hit the others' } : { de: 'offen angemeldet würde es eher dir schaden', en: 'exposing would more likely hurt you' };
      if (verb === 'mond') return card === 'selbst' ? { de: 'so geht die Partie weiter, und du holst auf', en: 'that keeps the game going while you catch up' } : { de: 'so rücken alle anderen näher ans Ende', en: 'that pushes everybody else closer to the end' };
      const high = card && height(card) >= 9;                                       // Bube und höher
      if (verb === 'wahl') {
        if (state.wahl[seat].includes(card)) return { de: 'die behältst du besser', en: 'you had better keep that one' };
        if (isBlack(rules, card)) return { de: `${isBlack(rules, 'SQ.0') ? 'sie' : 'er'} allein kostet ${cost(rules, card)} Punkte`, en: `it costs ${cost(rules, card)} points by itself` };
        if (suit(card) === 'S' && black(rules) && height(card) > RANKS.indexOf(black(rules)[1])) return isBlack(rules, 'SQ.0') ? { de: 'hohes Pik ist gefährlich, solange die Dame im Spiel ist', en: 'high spades are dangerous while the queen is out' } : { de: 'hohes Pik ist gefährlich, solange der Bube im Spiel ist', en: 'high spades are dangerous while the jack is out' };
        if (high) return suit(card) === 'H' ? { de: 'hohe Herzen holen Stiche mit Strafpunkten', en: 'high hearts take tricks with penalty points' } : { de: 'so wirst du eine hohe Karte los', en: 'that gets rid of a high card' };
        return same.length <= 3 ? { de: `mit wenig ${name.de} kannst du früher abwerfen`, en: `with few ${name.en} you can throw cards away sooner` } : { de: 'die übrigen Karten brauchst du dringender', en: 'you need your other cards more' };
      }
      if (!trick.length) return height(card) <= 5 ? { de: 'niedrig, damit nimmt den Stich eher ein anderer', en: 'low, so somebody else will probably take the trick' } : same.length <= 2 ? { de: `danach hast du ${same.length === 1 ? 'kein' : 'kaum noch'} ${name.de} und kannst bald abwerfen`, en: `that leaves you ${same.length === 1 ? 'without' : 'with hardly any'} ${name.en}, so you can soon throw cards away` } : { de: 'das ist hier das kleinste Übel', en: 'it is the least of all evils here' };
      if (suit(card) !== suit(trick[0].card)) return cost(rules, card) > 0 ? { de: 'so gibst du Strafpunkte ab', en: 'that hands penalty points to somebody else' } : high ? { de: 'eine hohe Karte weniger, die später sticht', en: 'one high card fewer to win tricks later' } : same.length <= 2 ? { de: `bald hast du kein ${name.de} mehr`, en: `soon you will have no ${name.en} left` } : { de: 'die brauchst du am wenigsten', en: 'it is the one you need least' };
      const pain = kit.sum(trick, (t) => cost(rules, t.card)) + (state.count === 0 && state.rest?.length ? 1 : 0); const best = ahead(state, trick); const top = best ? height(best.card) : -1;
      if (state.count === 0 && !rules.erster && !state.rest?.length && height(card) === Math.max(...same.map(height))) return { de: 'der erste Stich kostet nichts, also weg mit der höchsten', en: 'the first trick costs nothing, so off goes the highest' };
      if (height(card) < top) return { de: 'damit bleibst du unter der höchsten Karte', en: 'that stays below the highest card' };
      if (height(card) === top && state.decks > 1 && rules.gleich === 'aufheben') return { de: 'die beiden gleichen Karten heben sich auf', en: 'the two equal cards cancel out' };
      return trick.length === state.hands.length - 1 && !pain ? { de: 'der Stich kostet nichts, also weg mit der hohen Karte', en: 'the trick is free, so off goes the high card' } : { de: 'darunter kommst du ohnehin nicht', en: 'you cannot get below it anyway' };
    },

    view(state, seat) {
      const { phase, hands, rules, trick } = state; const over = phase === 'ende'; const mine = playableNow(state, seat); const up = state.doppelt || []; const early = phase === 'geben' || phase === 'melden'; const lady = dark(rules);
      const times = (c) => (face(c) === TEN ? '×4' : '×2'); const tag = (c) => (up.includes(c) ? { mark: times(c), tone: 'gold' } : (state.neu[seat] || []).includes(c) ? { mark: { de: 'neu', en: 'new' } } : {});
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.map((c) => show(c, tag(c))) : over ? h.map((c) => show(c)) : hide(h.filter((c) => !up.includes(c)).length, `h${i}-`) }));
      if (!over) hands.forEach((h, i) => { const open = i === seat ? [] : h.filter((c) => up.includes(c)); if (open.length) zones.push({ id: `offen${i}`, kind: 'tray', owner: i, slots: open.length, cards: open.map((c, slot) => show(c, { slot })) }); });
      zones.push({ id: 'trick', kind: 'trick', cards: trick.map((t) => show(t.card, { by: t.seat })) });
      if (state.liegt?.length && !over) zones.push({ id: 'liegt', kind: 'stack', label: { de: 'Bleibt liegen', en: 'Left over' }, count: state.liegt.length, cards: [show(state.liegt.at(-1))] });
      if (state.rest?.length && !over) zones.push({ id: 'rest', kind: 'stack', label: { de: 'Übrig', en: 'Spare' }, count: state.rest.length, cards: hide(1, 'rest') });
      const seats = hands.map((h, i) => {
        const pain = taken(state, i); const badges = [];
        if (phase === 'geben') badges.push(state.fertig[i] ? { text: { de: 'fertig', en: 'ready' }, tone: 'green' } : { text: { de: 'sucht aus', en: 'choosing' }, tone: 'muted' });
        else if (phase !== 'melden') badges.push({ text: String(pain), icon: 'H', tone: state.won[i].some((c) => isBlack(rules, c)) ? 'red' : 'muted' });
        for (const c of state.won[i]) if (special(rules, c)) badges.push(face(c) === TEN ? { text: times(c), icon: 'C', tone: 'red' } : { text: up.includes(c) ? '−20' : '−10', icon: 'D', tone: 'gold' });
        if (!early && state.sum.some((x) => x)) badges.push({ text: { de: `ges. ${minus(state.sum[i])}`, en: `total ${minus(state.sum[i])}` }, tone: 'muted' });
        if (state.teams && seat >= 0 && i !== seat && state.teams[i] === state.teams[seat] && hands.length < 7) badges.push({ text: { de: 'Partner', en: 'partner' }, tone: 'blue' });
        return { cards: h.length, tricks: state.tricks[i], points: pain, badges };
      });
      const facts = [];
      if (!early) {
        if (!rules.offen) facts.push({ label: { de: 'Herz', en: 'Hearts' }, value: state.broken ? { de: 'offen', en: 'broken' } : { de: 'noch gesperrt', en: 'not broken' } });
        if (lady) {
          const label = { de: lady.de, en: cap(lady.en) }; const at = state.won.flatMap((w, i) => w.filter((c) => isBlack(rules, c)).map(() => i)); const all = state.decks || 1; const out = all - state.gone.filter((c) => isBlack(rules, c)).length;
          facts.push(at.length === all && new Set(at).size === 1 ? { label, seat: at[0] } : { label, value: all === 1 ? (out ? { de: 'im Spiel', en: 'still out' } : { de: 'liegt', en: 'on the table' }) : out ? { de: `${out} im Spiel`, en: `${out} still out` } : { de: 'beide weg', en: 'both gone' } });
        }
        if (state.liegt?.length) facts.push({ label: { de: 'Bleibt liegen', en: 'Left over' }, value: String(kit.sum(state.liegt, (c) => worth(state, c))) });
        const open = up.filter((c) => !state.won.some((w) => w.includes(c))); if (open.length && !over) facts.push({ label: { de: 'Offen', en: 'Exposed' }, value: { de: open.map((c) => kit.cardName(c).de).join(', '), en: open.map((c) => kit.cardName(c).en).join(', ') } });
      }
      const last = state.last && { winner: state.last.winner, cards: [...state.last.cards.map((t) => show(t.card, { by: t.seat })), ...(state.last.extra || []).map((c) => show(c, { by: state.last.winner, note: { de: 'war übrig', en: 'spare card' } }))], ...(state.last.none ? { label: { de: 'Alles aufgehoben, der Stich bleibt liegen', en: 'All cancelled, the trick stays on the table' } } : {}) };
      return { phase: ['spiel', 'stich', 'start'].includes(phase) ? 'play' : phase, prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, dealer: null, ...(rules.wert ? { round: { de: `Runde ${state.round}, bis ${state.goal} Punkte`, en: `Round ${state.round}, to ${state.goal} points` } } : {}), ...(mine ? { why: why(state, seat, mine) } : {}), ...(last ? { lastTrick: last } : {}) };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const { rules } = state; const { got, own, moon, crew, sun, half, points } = score(state);
      const end = points.map((p, i) => state.sum[i] + p); const best = Math.min(...end); const done = !!rules.wert && Math.max(...end) >= state.goal && new Set(end.map((x, i) => (x === best ? side(state, i) : null)).filter((x) => x !== null)).size === 1;   // Herz nach Kartenwert: Das Punktziel verwaltet das Spiel selbst
      const base = { points: points.map((p) => 0 - p), ...(done ? { matchOver: true } : {}) };
      if (state.foul != null) return { ...base, winners: points.map((_, i) => i).filter((i) => side(state, i) !== side(state, state.foul)), title: { de: `Foul: {s${state.foul}}`, en: `Foul: {s${state.foul}}` }, lines: [{ label: { de: `{s${state.foul}}: falsche Karte gespielt`, en: `{s${state.foul}}: played a wrong card` }, value: String(points[state.foul]) }], heads: points.map((p) => (p ? { de: 'Gefailt!', en: 'Foul!' } : { de: 'Glück gehabt!', en: 'Lucky you!' })) };
      const least = Math.min(...points); const ladies = state.won.flatMap((w, i) => w.filter((c) => isBlack(rules, c)).map(() => i)); const lady = dark(rules); const up = state.doppelt || [];
      const lines = points.map((p, i) => {
        const won = state.won[i]; const hearts = won.filter((c) => suit(c) === 'H'); const parts = { de: [], en: [] }; const add = (de, en) => { parts.de.push(de); parts.en.push(en); }; const n = ladies.filter((x) => x === i).length;
        if (hearts.length) { const sum = rules.wert || rules.damen === 'herz' || up.some((c) => face(c) === 'HA') ? ` (${kit.sum(hearts, (c) => worth(state, c))})` : ''; add(`${hearts.length} Herz${sum}`, `${hearts.length} ${hearts.length === 1 ? 'heart' : 'hearts'}${sum}`); }
        if (n) { const x = won.some((c) => isBlack(rules, c) && up.includes(c)); add(`${n > 1 ? 'zweimal ' : ''}${lady.de}${x ? ' offen' : ''}`, `${n > 1 ? 'twice the ' : ''}${lady.en}${x ? ' (exposed)' : ''}`); }
        if (rules.maria) for (const [f, de, en] of [['SK', 'Pik-König', 'king of spades'], ['SA', 'Pik-Ass', 'ace of spades']]) { const k = won.filter((c) => face(c) === f).length; if (k) add(`${k > 1 ? 'zweimal ' : ''}${de}`, `${k > 1 ? 'twice the ' : ''}${en}`); }
        for (const c of won) if (special(rules, c)) { const name = kit.cardName(c); add(face(c) === TEN ? `Kreuz-Zehn mal ${up.includes(c) ? 4 : 2}` : name.de, face(c) === TEN ? `ten of clubs times ${up.includes(c) ? 4 : 2}` : name.en.toLowerCase()); }
        if (half[i]) add('genau getroffen', 'exact hit'); if (!parts.de.length) add('nichts', 'nothing');
        return { label: { de: `{s${i}}: ${parts.de.join(', ')}`, en: `{s${i}}: ${parts.en.join(', ')}` }, value: minus(state.teams ? own[i] : p) };
      });
      if (state.teams) for (const t of [...new Set(state.teams)]) { const list = state.teams.map((x, i) => (x === t ? i : -1)).filter((i) => i >= 0); lines.push({ label: { de: `Zusammen: ${list.map(s).join(' und ')}`, en: `Together: ${list.map(s).join(' and ')}` }, value: minus(points[list[0]]) }); }
      const notes = []; if (state.early) notes.push({ de: 'Alle Strafpunkte sind verteilt, deshalb endet die Runde früher.', en: 'All penalty points are gone, so the round ends early.' });
      // Besondere Erfolge (paket.json, feats). Zwei davon zählen Strafpunkte einer ganzen Partie bis 100.
      const first = !rules.wert && !state.teams && state.goal >= 100 && Math.max(...end) >= state.goal ? best : Infinity;
      const feats = points.map((_, i) => [moon === i && got[i] === total(state) && lady === BLACK.SQ && 'mond', end[i] === first && first < 40 && 'unter40', end[i] === first && first < 20 && 'unter20', moon < 0 && !state.tricks[i] && 'stichlos', lady === BLACK.SQ && state.gruss >> i & 1 && 'gruss'].filter(Boolean));
      const names = [...new Set(ladies)].map(s); const list = points.map((_, i) => i).filter((i) => points[i] === least);
      const who = moon >= 0 ? (crew.length > 1 && got[moon] !== total(state) ? { de: crew.map(s).join(' und '), en: crew.map(s).join(' and ') } : { de: s(moon), en: s(moon) }) : null;
      return {
        ...(feats.some((f) => f.length) ? { feats } : {}), ...base,
        winners: moon >= 0 ? points.map((_, i) => i).filter((i) => side(state, i) === side(state, moon)) : list, lines, notes,
        title: moon >= 0 ? (sun ? { de: `Alle Stiche: ${who.de}`, en: `Shot the sun: ${who.en}` } : { de: `Durchmarsch: ${who.de}`, en: `Shot the moon: ${who.en}` }) : names.length ? { de: `${lady.de}: ${names.join(' und ')}`, en: `${cap(lady.en)}: ${names.join(' and ')}` } : { de: `Am wenigsten: ${list.map(s).join(', ')}`, en: `Fewest points: ${list.map(s).join(', ')}` },
        heads: points.map((p, i) => (moon >= 0 && crew.includes(i) ? { de: sun ? 'Alle Stiche!' : 'Durchmarsch!', en: sun ? 'You shot the sun!' : 'You shot the moon!' } : got[i] === 0 && moon < 0 && !p ? { de: 'Sauber geblieben!', en: 'Not a single point!' } : p === 1 ? { de: 'Ein Strafpunkt', en: 'One penalty point' } : p < 0 ? { de: `${-p} Punkte abgebaut`, en: `${-p} points off` } : { de: `${p} Strafpunkte`, en: `${p} penalty points` })),
      };
    },

    /** Spielhilfe „Foul“: Eine falsche Karte beendet die Runde. */
    foul(state, seat) { if (state.phase === 'spiel') { state.foul = seat; state.phase = 'ende'; state.turn = null; } },

    /** Mischt neu, was seat nicht wissen kann: fremde Hände, den verdeckten Rest und was die anderen ausgesucht haben. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const others = state.hands.map((_, i) => i).filter((i) => i !== seat); const { rules } = state; const spare = state.rest || [];
      const sure = state.hands.map((h, i) => (i === seat ? [] : h.filter((c) => state.known[i][c] === seat || state.doppelt?.includes(c)))); const pool = [...others.flatMap((i) => state.hands[i].filter((c) => !sure[i].includes(c))), ...spare];
      const holds = (i, c) => (i === undefined ? c !== state.first : !state.voids[i][suit(c)] && !(state.phase === 'start' && c === state.first && i !== state.turn) && !(state.ohne?.[i] && isBlack(rules, c)));
      const got = spread(pool, [...others.map((i) => state.hands[i].length - sure[i].length), ...(spare.length ? [spare.length] : [])], (k, c) => holds(others[k], c), rng); if (spare.length) x.rest = got[others.length];
      others.forEach((i, k) => { x.hands[i] = sorted([...sure[i], ...got[k]]); x.wahl[i] = []; x.neu[i] = []; x.known[i] = Object.fromEntries(sure[i].map((c) => [c, seat])); if (state.fertig[i] && state.phase === 'geben') x.wahl[i] = kit.shuffle(x.hands[i], rng).slice(0, many(state)); });
      return x;
    },
  };

  function playableNow(state, seat) { return state.phase === 'spiel' && state.turn === seat ? playable(state, seat) : null; }
};
