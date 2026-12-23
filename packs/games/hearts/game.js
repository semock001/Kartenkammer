/*
 * Hearts (Black Lady). Jeder Stich mit Herz oder der Pik-Dame kostet Strafpunkte, nur wer alle holt, geht leer aus.
 *
 * state.phase:  geben  → alle suchen gleichzeitig drei Karten zum Weitergeben aus
 *               start  → kurze Pause, dann fällt die niedrigste Kreuz-Karte von selbst
 *               spiel  → state.turn legt eine Karte
 *               stich  → der Stich wird eingesammelt (automatisch)
 *               ende
 * Strafpunkte stehen im Zustand als positive Zahlen. Erst result() macht ein Minus daraus (manifest.penalty).
 */
export default (kit) => {
  const { rank, suit, show, hide } = kit;
  const RANKS = '23456789TJQKA'; const height = (c) => RANKS.indexOf(rank(c)); const QUEEN = 'SQ.0'; const JACK = 'DJ.0';
  const LEFT_OUT = { 3: ['D2.0'], 4: [], 5: ['C2.0', 'D2.0'] };   // damit alle gleich viele Karten haben
  const SUIT = { C: { de: 'Kreuz', en: 'clubs' }, S: { de: 'Pik', en: 'spades' }, H: { de: 'Herz', en: 'hearts' }, D: { de: 'Karo', en: 'diamonds' } };
  const ORDER = 'DCSH';                                            // Herz liegt rechts, Rot und Schwarz wechseln sich ab
  const sorted = (hand) => hand.slice().sort((a, b) => ORDER.indexOf(suit(a)) - ORDER.indexOf(suit(b)) || height(a) - height(b));
  const s = (i) => `{s${i}}`; const minus = (n) => String(n).replace('-', '−');

  /** Strafpunkte einer Karte. Der Karo-Bube zählt hier nicht, er wird erst am Schluss abgezogen. */
  const cost = (rules, c) => (suit(c) === 'H' ? 1 : c === QUEEN ? 13 : rules.maria && c === 'SK.0' ? 10 : rules.maria && c === 'SA.0' ? 7 : 0);
  const total = (rules) => (rules.maria ? 43 : 26);
  const taken = (state, seat) => kit.sum(state.won[seat], (c) => cost(state.rules, c));

  /** An wen geht es in dieser Runde? 0 heißt: gar nicht. */
  function distance(n, round, how) {
    if (how === 'nie') return 0; if (how === 'links') return 1;
    const ring = { 3: [1, 2, 0], 4: [1, 3, 2, 0], 5: [1, 4, 2, 3, 0] }[n]; return ring[(round - 1) % ring.length];
  }

  /** Welche Karten darf seat jetzt legen? */
  function playable(state, seat) {
    const hand = state.hands[seat]; const { rules, trick } = state;
    if (trick.length) {
      const led = suit(trick[0].card); const same = hand.filter((c) => suit(c) === led); if (same.length) return same;
      if (state.count === 0 && !rules.erster) { const clean = hand.filter((c) => !cost(rules, c)); if (clean.length) return clean; }
      return hand;
    }
    if (state.broken || rules.offen) return hand;
    const other = hand.filter((c) => suit(c) !== 'H'); return other.length ? other : hand;
  }

  /**
   * Verteilt Karten zufällig auf Plätze: need[i] Karten für Platz i, may(i, karte) sagt, ob er sie haben kann.
   * Die Karten mit den wenigsten Möglichkeiten kommen zuerst. Geht es nicht auf, wird getauscht.
   */
  function spread(cards, need, may, rng) {
    const n = need.length; const left = need.slice(); const out = need.map(() => []);
    const list = kit.shuffle(cards, rng).map((c) => { const who = []; for (let i = 0; i < n; i++) if (may(i, c)) who.push(i); return { c, who }; }).sort((a, b) => a.who.length - b.who.length);
    for (const { c, who } of list) {
      let sum = 0; for (const i of who) sum += left[i];
      if (sum > 0) { let x = rng() * sum; let k = who[who.length - 1]; for (const i of who) { x -= left[i]; if (x < 0 && left[i]) { k = i; break; } } while (!left[k]) k = who[(who.indexOf(k) + 1) % who.length]; out[k].push(c); left[k] -= 1; continue; }
      let done = false;                                              // alle, die sie haben dürften, sind voll: einer von ihnen gibt etwas ab
      for (const i of who) for (let j = 0; j < n && !done; j++) if (left[j]) { const at = out[i].findIndex((x) => may(j, x)); if (at >= 0) { out[j].push(out[i][at]); out[i][at] = c; left[j] -= 1; done = true; } }
      if (!done) { const j = left.findIndex((x) => x > 0); out[j].push(c); left[j] -= 1; }
    }
    return out;
  }

  /* ------------------------------------------------------------ Ablauf */
  function begin(state) { state.phase = 'start'; state.turn = state.hands.findIndex((h) => h.includes(state.first)); }

  function put(state, seat, card, ctx) {
    const { rules, trick } = state;
    if (trick.length && suit(card) !== suit(trick[0].card)) state.voids[seat][suit(trick[0].card)] = true;
    if (!trick.length && suit(card) === 'H' && !state.broken && !rules.offen) for (const x of 'CSD') state.voids[seat][x] = true;   // hat nur noch Herz
    state.hands[seat] = state.hands[seat].filter((c) => c !== card); state.neu[seat] = []; delete state.known[seat][card];
    trick.push({ seat, card }); state.phase = 'spiel';
    if (!state.broken && (suit(card) === 'H' || (rules.dame && card === QUEEN))) { state.broken = true; if (!rules.offen) ctx.emit({ type: 'bonus', seat, sound: 'close', text: { de: 'Herz ist offen', en: 'Hearts are broken' } }); }
    if (card === QUEEN) ctx.emit({ type: 'say', sound: 'double', seat, text: { de: 'Die Pik-Dame!', en: 'The queen of spades!' } });
    if (trick.length === state.hands.length) { state.phase = 'stich'; state.turn = null; } else state.turn = (seat + 1) % state.hands.length;
  }

  function winner(trick) { let best = trick[0]; for (const t of trick) if (suit(t.card) === suit(best.card) && height(t.card) > height(best.card)) best = t; return best.seat; }

  function collect(state, ctx) {
    const { rules, trick } = state; const w = winner(trick); const cards = trick.map((t) => t.card); const pain = kit.sum(cards, (c) => cost(rules, c));
    state.won[w].push(...cards.filter((c) => cost(rules, c) || (rules.karobube && c === JACK))); state.tricks[w] += 1; state.count += 1;
    state.last = { winner: w, cards: trick }; state.trick = []; state.turn = w; state.phase = 'spiel';
    ctx.emit({ type: 'trick', seat: w, value: pain, ...(pain ? { text: `+${pain}` } : {}) });
    if (rules.karobube && cards.includes(JACK)) ctx.emit({ type: 'bonus', seat: w, text: { de: 'Karo-Bube: −10', en: 'Jack of diamonds: −10' } });
    const rest = state.hands.flat(); const open = rest.some((c) => cost(rules, c) || (rules.karobube && c === JACK));
    if (!open) { state.phase = 'ende'; state.turn = null; state.early = rest.length > 0; }
  }

  /** Strafpunkte der Runde je Sitz, dazu, ob jemand durchmarschiert ist. */
  function score(state) {
    const { rules } = state; const all = total(rules);
    if (state.foul != null) { const p = state.hands.map((_, i) => (i === state.foul ? all : 0)); return { got: p, moon: -1, half: p.map(() => 0), points: p }; }   // falsch gespielt: alles geht an ihn
    const got = state.won.map((_, i) => taken(state, i)); const moon = got.indexOf(all);
    const points = moon < 0 ? got.slice() : got.map((_, i) => (rules.durchmarsch === 'selbst' ? (i === moon ? -all : 0) : i === moon ? 0 : all));
    if (rules.karobube) state.won.forEach((w, i) => { if (w.includes(JACK)) points[i] -= 10; });
    const half = points.map((p, i) => { const sum = state.sum[i] + p; return rules.genau && state.goal && sum === state.goal ? sum - Math.floor(state.goal / 2) : 0; });
    return { got, moon, half, points: points.map((p, i) => p - half[i]) };
  }

  /* ------------------------------------------------------------- Texte */
  function where(state, seat) {
    const n = state.hands.length; const d = state.weit; const to = (seat + d) % n;
    const dir = d === 1 ? { de: 'nach links', en: 'to the left' } : d === n - 1 ? { de: 'nach rechts', en: 'to the right' } : n === 4 ? { de: 'nach gegenüber', en: 'across' } : { de: 'zwei Plätze weiter', en: 'two seats on' };
    return { to, dir };
  }
  function prompt(state, seat) {
    const { phase, turn, trick } = state;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'geben') {
      if (seat >= 0 && !state.fertig[seat]) { const { to, dir } = where(state, seat); const k = 3 - state.wahl[seat].length; return k ? { de: `Such ${['', 'noch eine Karte', 'noch zwei Karten', 'drei Karten'][k]} für ${s(to)} aus (${dir.de})`, en: `Pick ${['', 'one more card', 'two more cards', 'three cards'][k]} for ${s(to)} (${dir.en})` } : { de: `Diese drei Karten gehen an ${s(to)}`, en: `These three cards go to ${s(to)}` }; }
      return { de: 'Die anderen suchen noch Karten aus', en: 'The others are still choosing cards' };
    }
    if (phase === 'start') { const c = kit.cardName(state.first); return turn === seat ? { de: `Du hast ${artikel(state)} und spielst aus`, en: `You have the ${c.en} and lead` } : { de: `${s(turn)} hat ${artikel(state)} und spielt aus`, en: `${s(turn)} has the ${c.en} and leads` }; }
    if (phase === 'stich') { const w = winner(trick); return w === seat ? { de: 'Der Stich geht an dich', en: 'You take the trick' } : { de: `Der Stich geht an ${s(w)}`, en: `${s(w)} takes the trick` }; }
    if (turn !== seat) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (!trick.length) return { de: 'Du spielst aus', en: 'You lead' };
    const led = suit(trick[0].card); return state.hands[seat].some((c) => suit(c) === led) ? { de: `Du bist dran: ${SUIT[led].de} bedienen`, en: `Your turn: follow ${SUIT[led].en}` } : { de: `Kein ${SUIT[led].de}: Wirf ab, was du loswerden willst`, en: `No ${SUIT[led].en}: throw off what you want to lose` };
  }
  const artikel = (state) => (state.first === 'C2.0' ? 'die Kreuz-Zwei' : 'die Kreuz-Drei');

  /** Hat bisher ein Einziger alle Strafpunkte, gilt „bleib klein“ nicht mehr: Er kann durchmarschieren, die anderen müssen das verhindern. */
  function moonTip(state, seat) {
    const { trick } = state; const who = state.won.findIndex((_, i) => taken(state, i) >= 8); if (who < 0 || state.won.some((_, i) => i !== who && taken(state, i))) return null;
    if (who !== seat) return state.won[who].filter((c) => suit(c) === 'H').length < 4 ? null : { de: `${s(who)} hat bisher alle Strafpunkte. Hol dir einen Stich mit Herz, dann platzt der Durchmarsch.`, en: `${s(who)} has every penalty point so far. Take one trick with a heart to stop the moon shot.` };
    const hand = state.hands[seat]; if (hand.filter((c) => height(c) >= 8).length * 2 < hand.length) return null;                  // mit kleinen Karten wird das nichts
    if (!trick.length) return { de: 'Du hast bisher alle Strafpunkte. Für den Durchmarsch brauchst du auch den Rest: Spiel hohe Karten aus.', en: 'You have every penalty point so far. To shoot the moon you need the rest as well: lead high cards.' };
    if (hand.every((c) => suit(c) === 'H') && suit(trick[0].card) !== 'H') return null;
    return hand.some((c) => suit(c) === suit(trick[0].card)) ? { de: 'Du hast bisher alle Strafpunkte. Für den Durchmarsch musst du jeden Stich mit Strafpunkten gewinnen.', en: 'You have every penalty point so far. To shoot the moon you must win every trick with penalty points.' } : { de: 'Für den Durchmarsch brauchst du Herz und deine hohen Karten noch. Wirf etwas anderes ab.', en: 'You still need your hearts and high cards to shoot the moon. Throw off something else.' };
  }

  function tip(state, seat) {
    const { phase, turn, trick, rules } = state; const hand = state.hands[seat]; if (!hand) return null;
    if (phase === 'geben' && !state.fertig[seat]) return { de: 'Gib hohe Karten weg: Pik-Dame, Pik-König, Pik-Ass und hohe Herzen. Oder werde eine Farbe ganz los.', en: 'Pass high cards: the queen, king and ace of spades, and high hearts. Or get rid of a whole suit.' };
    if (phase !== 'spiel' || turn !== seat) return null;
    const moon = moonTip(state, seat); if (moon) return moon;
    const queen = state.gone.includes(QUEEN);
    if (!trick.length) return !state.broken && !rules.offen ? { de: 'Herz darfst du erst ausspielen, wenn schon eines gefallen ist. Niedrige Karten sind sicher.', en: 'You may not lead hearts until one has been played. Low cards are safe.' } : { de: 'Mit niedrigen Karten gibst du den Stich ab.', en: 'Low cards hand the trick to somebody else.' };
    const led = suit(trick[0].card); const follow = hand.some((c) => suit(c) === led);
    if (!follow) return state.count === 0 && !rules.erster ? { de: 'Im ersten Stich sind Herz und Pik-Dame verboten. Wirf eine hohe Karte ab.', en: 'Hearts and the queen of spades are not allowed in the first trick. Throw off a high card.' } : hand.includes(QUEEN) ? { de: 'Gute Gelegenheit, die Pik-Dame loszuwerden.', en: 'A good moment to get rid of the queen of spades.' } : { de: 'Jetzt darfst du abwerfen. Hohe Herzen gehen zuerst.', en: 'You may throw off now. High hearts go first.' };
    if (state.count === 0 && !rules.erster) return { de: 'Im ersten Stich gibt es keine Strafpunkte. Hohes Kreuz wirst du hier los, musst dann aber vielleicht ausspielen.', en: 'There are no penalty points in the first trick. You can shed a high club here, but may then have to lead.' };
    if (led === 'S' && !queen) return { de: 'Vorsicht mit Pik-Ass und Pik-König: Die Dame ist noch im Spiel.', en: 'Careful with the ace and king of spades: the queen is still out.' };
    return { de: 'Die höchste Karte der Farbe nimmt den Stich. Bleib möglichst darunter.', en: 'The highest card of the suit takes the trick. Try to stay below it.' };
  }

  /** Warum geht diese Karte gerade nicht? */
  function why(state, seat, ok) {
    const out = {}; const { trick, rules } = state;
    for (const c of state.hands[seat]) {
      if (ok.includes(c)) continue;
      if (trick.length) { const led = suit(trick[0].card); out[c] = state.hands[seat].some((x) => suit(x) === led) ? { de: `Du musst ${SUIT[led].de} bedienen`, en: `You must follow ${SUIT[led].en}` } : { de: 'Im ersten Stich sind Strafpunkte verboten', en: 'No penalty points in the first trick' }; } else out[c] = rules.dame ? { de: 'Erst muss ein Herz oder die Pik-Dame gefallen sein', en: 'A heart or the queen of spades must be played first' } : { de: 'Erst muss ein Herz abgeworfen worden sein', en: 'Somebody has to discard a heart first' };
    }
    return out;
  }

  return {
    /* Für ai.js */
    cost, playable, spread, taken, total, RANKS, QUEEN, JACK,

    setup(ctx) {
      const n = ctx.players; const { weitergeben, durchmarsch, karobube, maria, offen, dame, erster, genau } = ctx.options; const hands = Array.from({ length: n }, () => []);
      kit.shuffle(kit.buildDeck(ctx.manifest.deck).filter((c) => !LEFT_OUT[n].includes(c)), ctx.rng).forEach((c, i) => hands[(ctx.dealer + 1 + i) % n].push(c));
      ctx.emit({ type: 'deal' });
      const state = {
        phase: 'geben', hands: hands.map(sorted), turn: null, trick: [], last: null, count: 0, broken: false, early: false, gone: [], first: n === 5 ? 'C3.0' : 'C2.0',
        rules: { durchmarsch, karobube, maria, offen, dame, erster, genau }, weit: distance(n, ctx.round, weitergeben), wahl: hands.map(() => []), fertig: hands.map(() => false), neu: hands.map(() => []),
        won: hands.map(() => []), tricks: hands.map(() => 0), voids: hands.map(() => ({})), known: hands.map(() => ({})), sum: (ctx.totals || hands.map(() => 0)).map((x) => 0 - x), goal: ctx.goal || 0,
      };
      if (!state.weit) begin(state);
      return state;
    },

    turn: (state) => (state.phase === 'spiel' ? state.turn : state.phase === 'geben' ? state.fertig.map((_, i) => i).filter((i) => !state.fertig[i]) : null),

    auto(state) {
      if (state.phase === 'start') return { id: 'start', delay: state.weit ? 2400 : 1500 };
      if (state.phase === 'stich') return { id: 'stich', delay: 1000 };
      return null;
    },

    legal(state, seat) {
      if (state.phase === 'geben') {
        if (state.fertig[seat] !== false) return []; const wahl = state.wahl[seat];
        const list = state.hands[seat].filter((c) => wahl.length < 3 || wahl.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: wahl.includes(card) }));
        if (wahl.length === 3) list.push({ id: 'geben', label: { de: 'Karten weitergeben', en: 'Pass the cards' }, tone: 'gold' });
        return list;
      }
      if (state.phase !== 'spiel' || seat !== state.turn) return [];
      return playable(state, seat).map((card) => ({ id: `play:${card}`, card }));
    },

    apply(state, seat, id, ctx) {
      const [verb, card] = id.split(':');
      if (verb === 'wahl') state.wahl[seat] = state.wahl[seat].includes(card) ? state.wahl[seat].filter((c) => c !== card) : [...state.wahl[seat], card];
      else if (verb === 'geben') {
        state.fertig[seat] = true; if (!state.fertig.every(Boolean)) return;
        const n = state.hands.length; const gifts = state.wahl; state.wahl = gifts.map(() => []);
        state.hands = state.hands.map((h, i) => h.filter((c) => !gifts[i].includes(c)));
        gifts.forEach((g, i) => { const to = (i + state.weit) % n; state.hands[to].push(...g); state.neu[to] = g.slice(); for (const c of g) state.known[to][c] = i; });
        state.hands = state.hands.map(sorted); ctx.emit({ type: 'sound', name: 'take' }); begin(state);
      } else if (verb === 'start') { state.gone.push(state.first); put(state, state.turn, state.first, ctx); } else if (verb === 'stich') collect(state, ctx);
      else if (verb === 'play') { state.gone.push(card); put(state, seat, card, ctx); }
    },

    explain(state, seat, id) {
      const [verb, card] = id.split(':'); const { trick, rules } = state; const hand = state.hands[seat]; const same = card ? hand.filter((c) => suit(c) === suit(card)) : []; const name = card && SUIT[suit(card)];
      if (verb === 'geben') return { de: 'die machen am ehesten Ärger', en: 'these are the likeliest to cause trouble' };
      const high = card && height(card) >= 9;                                       // Bube und höher
      if (verb === 'wahl') {
        if (state.wahl[seat].includes(card)) return { de: 'die behältst du besser', en: 'you had better keep that one' };
        if (suit(card) === 'S' && height(card) >= 10) return card === QUEEN ? { de: 'sie allein kostet 13 Punkte', en: 'it costs 13 points by itself' } : { de: 'hohes Pik ist gefährlich, solange die Dame im Spiel ist', en: 'high spades are dangerous while the queen is out' };
        if (high) return suit(card) === 'H' ? { de: 'hohe Herzen holen Stiche mit Strafpunkten', en: 'high hearts take tricks with penalty points' } : { de: 'so wirst du eine hohe Karte los', en: 'that gets rid of a high card' };
        return same.length <= 3 ? { de: `mit wenig ${name.de} kannst du früher abwerfen`, en: `with few ${name.en} you can throw cards away sooner` } : { de: 'die übrigen Karten brauchst du dringender', en: 'you need your other cards more' };
      }
      if (!trick.length) return height(card) <= 5 ? { de: 'niedrig, damit nimmt den Stich eher ein anderer', en: 'low, so somebody else will probably take the trick' } : same.length <= 2 ? { de: `danach hast du ${same.length === 1 ? 'kein' : 'kaum noch'} ${name.de} und kannst bald abwerfen`, en: `that leaves you ${same.length === 1 ? 'without' : 'with hardly any'} ${name.en}, so you can soon throw cards away` } : { de: 'das ist hier das kleinste Übel', en: 'it is the least of all evils here' };
      if (suit(card) !== suit(trick[0].card)) return cost(rules, card) > 0 ? { de: 'so gibst du Strafpunkte ab', en: 'that hands penalty points to somebody else' } : high ? { de: 'eine hohe Karte weniger, die später sticht', en: 'one high card fewer to win tricks later' } : same.length <= 2 ? { de: `bald hast du kein ${name.de} mehr`, en: `soon you will have no ${name.en} left` } : { de: 'die brauchst du am wenigsten', en: 'it is the one you need least' };
      const pain = kit.sum(trick, (t) => cost(rules, t.card)); const top = Math.max(...trick.filter((t) => suit(t.card) === suit(trick[0].card)).map((t) => height(t.card)));
      if (state.count === 0 && !rules.erster && height(card) === Math.max(...same.map(height))) return { de: 'der erste Stich kostet nichts, also weg mit der höchsten', en: 'the first trick costs nothing, so off goes the highest' };
      if (height(card) < top) return { de: 'damit bleibst du unter der höchsten Karte', en: 'that stays below the highest card' };
      return trick.length === state.hands.length - 1 && !pain ? { de: 'der Stich kostet nichts, also weg mit der hohen Karte', en: 'the trick is free, so off goes the high card' } : { de: 'darunter kommst du ohnehin nicht', en: 'you cannot get below it anyway' };
    },

    view(state, seat) {
      const { phase, hands, rules, trick } = state; const over = phase === 'ende'; const mine = playableNow(state, seat);
      const face = (c) => show(c, (state.neu[seat] || []).includes(c) ? { mark: { de: 'neu', en: 'new' } } : {});
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.map(face) : over ? h.map((c) => show(c)) : hide(h.length, `h${i}-`) }));
      zones.push({ id: 'trick', kind: 'trick', cards: trick.map((t) => show(t.card, { by: t.seat })) });
      const seats = hands.map((h, i) => {
        const pain = taken(state, i); const badges = [];
        if (phase === 'geben') badges.push(state.fertig[i] ? { text: { de: 'fertig', en: 'ready' }, tone: 'green' } : { text: { de: 'sucht aus', en: 'choosing' }, tone: 'muted' });
        else badges.push({ text: String(pain), icon: 'H', tone: state.won[i].includes(QUEEN) ? 'red' : 'muted' });
        if (rules.karobube && state.won[i].includes(JACK)) badges.push({ text: '−10', icon: 'D', tone: 'gold' });
        if (phase !== 'geben' && state.sum.some((x) => x)) badges.push({ text: { de: `ges. ${minus(state.sum[i])}`, en: `total ${minus(state.sum[i])}` }, tone: 'muted' });
        return { cards: h.length, tricks: state.tricks[i], points: pain, badges };
      });
      const facts = [];
      if (phase !== 'geben') {
        if (!rules.offen) facts.push({ label: { de: 'Herz', en: 'Hearts' }, value: state.broken ? { de: 'offen', en: 'broken' } : { de: 'noch gesperrt', en: 'not broken' } });
        const lady = state.won.findIndex((w) => w.includes(QUEEN)); facts.push(lady >= 0 ? { label: { de: 'Pik-Dame', en: 'Queen of spades' }, seat: lady } : { label: { de: 'Pik-Dame', en: 'Queen of spades' }, value: state.gone.includes(QUEEN) ? { de: 'liegt', en: 'on the table' } : { de: 'im Spiel', en: 'still out' } });
      }
      return { phase: phase === 'spiel' || phase === 'stich' || phase === 'start' ? 'play' : phase, prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, dealer: null, ...(mine ? { why: why(state, seat, mine) } : {}), ...(state.last ? { lastTrick: { winner: state.last.winner, cards: state.last.cards.map((t) => show(t.card, { by: t.seat })) } } : {}) };
    },

    result(state) {
      if (state.phase !== 'ende') return null;
      if (state.foul != null) { const { points } = score(state); return { points: points.map((p) => 0 - p), winners: points.map((_, i) => i).filter((i) => i !== state.foul), title: { de: `Foul: {s${state.foul}}`, en: `Foul: {s${state.foul}}` }, lines: [{ label: { de: `{s${state.foul}}: falsche Karte gespielt`, en: `{s${state.foul}}: played a wrong card` }, value: String(points[state.foul]) }], heads: points.map((p) => (p ? { de: 'Gefailt!', en: 'Foul!' } : { de: 'Glück gehabt!', en: 'Lucky you!' })) }; }
      const { rules } = state; const { got, moon, half, points } = score(state); const least = Math.min(...points); const lady = state.won.findIndex((w) => w.includes(QUEEN));
      const lines = points.map((p, i) => {
        const hearts = state.won[i].filter((c) => suit(c) === 'H').length; const parts = { de: [], en: [] }; const add = (de, en) => { parts.de.push(de); parts.en.push(en); };
        if (hearts) add(`${hearts} Herz`, `${hearts} ${hearts === 1 ? 'heart' : 'hearts'}`); if (i === lady) add('Pik-Dame', 'queen of spades');
        if (rules.maria) { if (state.won[i].includes('SK.0')) add('Pik-König', 'king of spades'); if (state.won[i].includes('SA.0')) add('Pik-Ass', 'ace of spades'); }
        if (rules.karobube && state.won[i].includes(JACK)) add('Karo-Bube', 'jack of diamonds'); if (half[i]) add('genau getroffen', 'exact hit'); if (!parts.de.length) add('nichts', 'nothing');
        return { label: { de: `{s${i}}: ${parts.de.join(', ')}`, en: `{s${i}}: ${parts.en.join(', ')}` }, value: minus(p) };
      });
      const notes = []; if (state.early) notes.push({ de: 'Alle Strafpunkte sind verteilt, deshalb endet die Runde früher.', en: 'All penalty points are gone, so the round ends early.' });
      // Besondere Erfolge (paket.json, feats). Zwei davon zählen Strafpunkte einer ganzen Partie bis 100.
      const end = points.map((p, i) => state.sum[i] + p); const first = state.goal >= 100 && Math.max(...end) >= state.goal ? Math.min(...end) : Infinity;
      const feats = points.map((_, i) => [moon === i && 'mond', end[i] === first && first < 40 && 'unter40', end[i] === first && first < 20 && 'unter20'].filter(Boolean));
      return {
        ...(feats.some((f) => f.length) ? { feats } : {}),
        points: points.map((p) => 0 - p), winners: moon >= 0 ? [moon] : points.map((_, i) => i).filter((i) => points[i] === least), lines, notes,
        title: moon >= 0 ? { de: `Durchmarsch: {s${moon}}`, en: `Shot the moon: {s${moon}}` } : { de: `Pik-Dame: {s${lady}}`, en: `Queen of spades: {s${lady}}` },
        heads: points.map((p, i) => (moon === i ? { de: 'Durchmarsch!', en: 'You shot the moon!' } : got[i] === 0 && moon < 0 ? { de: 'Sauber geblieben!', en: 'Not a single point!' } : p === 1 ? { de: 'Ein Strafpunkt', en: 'One penalty point' } : p < 0 ? { de: `${-p} Punkte abgebaut`, en: `${-p} points off` } : { de: `${p} Strafpunkte`, en: `${p} penalty points` })),
      };
    },

    /** Spielhilfe „Foul“: Eine falsche Karte beendet die Runde. */
    foul(state, seat) { if (state.phase === 'spiel') { state.foul = seat; state.phase = 'ende'; state.turn = null; } },

    /** Mischt neu, was seat nicht wissen kann: fremde Hände und was die anderen zum Weitergeben ausgesucht haben. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const others = state.hands.map((_, i) => i).filter((i) => i !== seat);
      const sure = state.hands.map((h, i) => (i === seat ? [] : h.filter((c) => state.known[i][c] === seat))); const pool = others.flatMap((i) => state.hands[i].filter((c) => !sure[i].includes(c)));
      const holds = (i, c) => !state.voids[i][suit(c)] && !(state.phase === 'start' && c === state.first && i !== state.turn);
      const got = spread(pool, others.map((i) => state.hands[i].length - sure[i].length), (k, c) => holds(others[k], c), rng);
      others.forEach((i, k) => { x.hands[i] = sorted([...sure[i], ...got[k]]); x.wahl[i] = []; x.neu[i] = []; x.known[i] = Object.fromEntries(sure[i].map((c) => [c, seat])); if (state.fertig[i] && state.phase === 'geben') x.wahl[i] = kit.shuffle(x.hands[i], rng).slice(0, 3); });
      return x;
    },
  };

  function playableNow(state, seat) { return state.phase === 'spiel' && state.turn === seat ? playable(state, seat) : null; }
};
