/*
 * Pişti mit 52 Karten: zu zweit, zu dritt und zu viert (in Paaren).
 *
 * state.phase:  spiel  → jemand legt eine Karte
 *               frage  → Bluff-Pişti: Der Nächste glaubt oder zweifelt
 *               zeigen → die verdeckte Karte wird aufgedeckt (auto)
 *               nehmen → die Karte liegt neben dem Stapel, den sie nimmt, dann geht alles weg (auto)
 *               geben  → vier neue Karten für jeden (auto)
 *               rest   → am Ende bekommt jemand, was noch liegt (auto)
 *               ende
 * state.pile liegt von unten nach oben. Die ersten drei Karten einer Runde sind verdeckt: state.under nennt sie,
 * state.seen sagt je Sitz, ob er sie kennt. state.secret: geglaubte verdeckte Karten { seat, card }, die nur ihr Spieler kennt.
 */
export default (kit) => {
  const { show, hide } = kit; const ORDER = '23456789TJQKA'; const s = (i) => `{s${i}}`;
  const NAME = { A: ['Ass', 'ace'], J: ['Bube', 'jack'], Q: ['Dame', 'queen'], K: ['König', 'king'], T: ['10', '10'] };
  const word = (c, l) => NAME[c[1]]?.[l] || c[1]; const jack = (c) => c[1] === 'J';
  const withCard = (c) => ({ de: jack(c) ? 'mit dem Buben' : c[1] === 'A' || c[1] === 'K' ? `mit dem ${word(c, 0)}` : `mit der ${word(c, 0)}`, en: `with the ${word(c, 1)}` });
  const the = (c) => ({ de: { J: 'den Buben', K: 'den König', A: 'das Ass' }[c[1]] || `die ${word(c, 0)}`, en: `the ${word(c, 1)}` });
  const drop = (cards, gone) => cards.filter((c) => !gone.includes(c)); const sorted = (cards) => cards.slice().sort((a, b) => ORDER.indexOf(a[1]) - ORDER.indexOf(b[1]) || 'CSHD'.indexOf(a[0]) - 'CSHD'.indexOf(b[0]));
  const a = (c) => ({ de: { A: 'ein Ass', J: 'ein Bube', K: 'ein König' }[c[1]] || `eine ${word(c, 0)}`, en: `${/[A8]/.test(c[1]) ? 'an' : 'a'} ${word(c, 1)}` });
  const top = (state) => state.pile.at(-1);
  /** Ist card die allerletzte Karte der Runde? */
  const final = (state, card) => !state.stock.length && state.hands.every((h) => !drop(h, [card]).length);
  /** Nimmt diese Karte den Stapel? */
  const takes = (state, card) => state.pile.length > 0 && (jack(card) || card[1] === top(state)[1]);
  /** Punkte für einen Pişti mit dieser Karte, 0 heißt: Es ist keiner. */
  function pisti(state, card) {
    const { rules } = state; if (state.pile.length !== 1 || top(state)[1] !== card[1]) return 0; if (!rules.letzte && final(state, card)) return 0;
    return jack(card) ? { doppelt: 2, einfach: 1, nein: 0 }[rules.bube] * rules.wert : rules.wert;
  }

  /* ------------------------------------------------------------ Abrechnung */
  /** Was ist diese Karte wert? */
  const value = (rules, c) => (rules.xeri ? (c === 'DT.0' ? 2 : c === 'C2.0' || 'TJQKA'.includes(c[1]) ? 1 : 0) : c === 'DT.0' ? 3 : c === 'C2.0' ? 2 : c[1] === 'A' || jack(c) ? 1 : 0);
  function score(state) {
    const { piles, rules } = state; const out = []; const count = (fn) => piles.map((p) => p.filter(fn).length); const cards = piles.map((p) => p.length); const best = Math.max(...cards); const alone = cards.filter((x) => x === best).length === 1;
    out.push({ key: 'karten', counts: cards, by: cards.map((x) => (alone && x === best ? 3 : 0)) });
    out.push({ key: 'zehn', by: count((c) => c === 'DT.0').map((x) => x * (rules.xeri ? 2 : 3)) }); out.push({ key: 'zwei', by: count((c) => c === 'C2.0').map((x) => x * (rules.xeri ? 1 : 2)) });
    const aces = count((c) => c[1] === 'A'); const jacks = count(jack); out.push({ key: 'asse', counts: aces, by: aces }, { key: 'buben', counts: jacks, by: jacks });
    if (rules.xeri) { const more = count((c) => 'TQK'.includes(c[1]) && c !== 'DT.0'); out.push({ key: 'bilder', counts: more, by: more }); }
    out.push({ key: 'pisti', counts: state.fires.slice(), by: state.bonus.slice() }); return { lines: out, by: piles.map((_, k) => kit.sum(out, (x) => x.by[k])) };
  }

  /* ------------------------------------------------------------ Ablauf */
  function next(state, from = state.turn) { state.turn = (from + 1) % state.hands.length; state.phase = state.hands.some((h) => h.length) ? 'spiel' : state.stock.length ? 'geben' : 'rest'; }
  function fire(state, seat, points, ctx, big) {
    state.bonus[state.team[seat]] += points; state.fires[state.team[seat]] += 1; state.mine[seat] += 1; if (big) state.jacks[seat] = true;
    ctx.emit({ type: 'bonus', seat, sound: 'fire', big: true, value: points, text: big ? { de: 'Buben-Pişti!', en: 'Jack pişti!' } : { de: 'Pişti!', en: 'Pişti!' } }); ctx.emit({ type: 'sound', name: 'big' });
  }
  function collect(state, ctx) {
    const { seat, card } = state.take; const got = [...state.pile, ...(card ? [card] : [])]; const first = state.under.some((c) => got.includes(c)); if (first && state.rules.unten === 'nehmer') state.seen[seat] = true; if (first && state.rules.unten === 'alle') state.seen.fill(true);
    state.piles[state.team[seat]].push(...got); state.last = seat; state.lastTake = { seat, card, cards: got }; state.pile = []; state.take = null; ctx.emit({ type: 'sound', name: got.length > 4 ? 'take' : 'trick' }); next(state);
  }

  /* ------------------------------------------------------------- Ansicht */
  /** Darf seat diese Karte aus dem Stapel sehen? */
  const knows = (state, seat, c) => (state.under.includes(c) ? state.rules.unten === 'offen' || (seat >= 0 && state.seen[seat]) : !state.secret.some((x) => x.card === c && x.seat !== seat));
  /** Wer sieht die drei verdeckten Karten gerade, weil er sie nimmt? */
  const peeks = (state, seat) => state.phase === 'nehmen' && state.rules.unten !== 'niemand' && (state.rules.unten === 'alle' || state.take.seat === seat);

  function prompt(state, seat) {
    const { phase, turn, take, claim } = state; const you = (x, a, b) => (x === seat ? a : b); if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'nehmen') { const n = state.pile.length; const what = n === 1 ? the(state.pile[0]) : { de: `${n} Karten`, en: `${n} cards` }; const c = take.card && !take.hidden ? withCard(take.card) : { de: '', en: '' }; return you(take.seat, { de: `Du nimmst ${what.de} ${c.de}`.trim(), en: `You take ${what.en} ${c.en}`.trim() }, { de: `${s(take.seat)} nimmt ${what.de} ${c.de}`.trim(), en: `${s(take.seat)} takes ${what.en} ${c.en}`.trim() }); }
    if (phase === 'geben') return { de: 'Vier neue Karten für alle', en: 'Four new cards for everyone' };
    if (phase === 'rest') { const g = heir(state); return !state.pile.length ? { de: 'Alle Karten sind gespielt', en: 'All cards are played' } : g === null ? { de: 'Die letzten Karten bekommt niemand', en: 'Nobody gets the last cards' } : you(g, { de: 'Die letzten Karten gehören dir', en: 'The last cards are yours' }, { de: `${s(g)} bekommt die letzten Karten`, en: `${s(g)} gets the last cards` }); }
    if (phase === 'zeigen') return claim.points ? { de: `Es stimmt: ${word(claim.card, 0)} auf ${word(top(state), 0)}`, en: `It is true: ${word(claim.card, 1)} on ${word(top(state), 1)}` } : { de: `Geblufft! Es ist ${a(claim.card).de}`, en: `A bluff! It is ${a(claim.card).en}` };
    if (phase === 'frage') return turn === seat ? { de: `Hat ${s(claim.seat)} wirklich eine passende Karte?`, en: `Does ${s(claim.seat)} really have a match?` } : { de: `${s(turn)} überlegt, ob das stimmt`, en: `${s(turn)} is wondering if that is true` };
    if (turn !== seat) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    return { de: 'Du bist dran: Leg eine Karte', en: 'Your turn: play a card' };
  }
  function tip(state, seat) {
    const { phase, turn, pile, rules } = state; if (turn !== seat) return null; const hand = state.hands[seat] || [];
    if (phase === 'frage') return { de: `Glaubst du es, bekommt ${s(state.claim.seat)} ${rules.wert} Punkte. Zweifelst du, geht es um das Doppelte: für ${s(state.claim.seat)}, wenn es stimmt, sonst für dich.`, en: `If you believe it, ${s(state.claim.seat)} gets ${rules.wert} points. If you doubt it, twice that is at stake: for ${s(state.claim.seat)} if it is true, for you if not.` };
    if (phase !== 'spiel') return null; if (!pile.length) return { de: 'Der Tisch ist leer. Leg etwas, das der Nächste wohl nicht hat, sonst macht er einen Pişti.', en: 'The table is empty. Play something the next player probably does not have, or they score a pişti.' };
    const fits = hand.find((c) => c[1] === top(state)[1]); const p = fits ? pisti(state, fits) : 0;
    if (p) return { de: `Es liegt nur eine Karte da, und du hast den gleichen Wert: Das ist ein Pişti und bringt ${p} Punkte.`, en: `There is just one card and you hold the same value: that is a pişti, worth ${p} points.` };
    if (fits) return { de: `Gleicher Wert nimmt alles. ${withCard(fits).de[0].toUpperCase()}${withCard(fits).de.slice(1)} gehört dir der ganze Stapel.`, en: `The same value takes everything. The whole pile is yours ${withCard(fits).en}.` };
    if (hand.some(jack)) return pile.length > 3 || kit.sum(pile.filter((c) => knows(state, seat, c)), (c) => value(rules, c)) > 1 ? { de: 'Ein Bube nimmt jeden Stapel. Dieser hier lohnt sich.', en: 'A jack takes any pile. This one is worth it.' } : { de: 'Ein Bube nimmt jeden Stapel. Heb ihn für einen großen oder wertvollen auf.', en: 'A jack takes any pile. Save it for a big or valuable one.' };
    return { de: 'Nichts passt, deine Karte bleibt also liegen. Behalte Asse und besondere Karten, bis du damit etwas nehmen kannst.', en: 'Nothing matches, so your card stays there. Keep aces and special cards until they can take something.' };
  }
  /** Wer bekommt am Ende den Rest? */
  const heir = (state) => (state.rules.rest === 'niemand' ? null : state.rules.rest === 'geber' ? state.dealer : state.last);

  return {
    /* Für ai.js */
    value, score, takes,

    setup(ctx) {
      const n = ctx.players; const o = ctx.options; const team = ctx.teams || Array.from({ length: n }, (_, i) => i); const sides = Math.max(...team) + 1; const zero = () => Array(sides).fill(0);
      const stock = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng); const hands = Array.from({ length: n }, () => stock.splice(0, 4)); const pile = stock.splice(0, 4);
      // Ein Bube obenauf nähme dem Ersten jede Wahl: Er kommt in den Stapel zurück, unter die drei verdeckten, oder er bleibt
      for (let i = 0; i < 4 && jack(pile[3]) && o.start !== 'bleibt'; i++) { const c = pile.pop(); if (o.start === 'unten') pile.unshift(c); else { pile.push(stock.shift()); stock.splice(ctx.rng.int(stock.length + 1), 0, c); } }
      ctx.emit({ type: 'deal' });
      return {
        phase: 'spiel', turn: (ctx.dealer + 1) % n, dealer: ctx.dealer, hands, stock, pile, under: pile.slice(0, 3), seen: Array(n).fill(o.unten === 'offen'), secret: [], team, piles: Array.from({ length: sides }, () => []), bonus: zero(), fires: zero(), mine: Array(n).fill(0), jacks: Array(n).fill(false),
        miss: Array(n).fill(''), last: null, take: null, claim: null, lastTake: null, bluffs: 0, sum: zero().map((_, k) => ctx.totals?.[team.indexOf(k)] || 0), goal: ctx.goal || 0,
        rules: { wert: o.wert, bube: o.bube, letzte: o.letzte, unten: o.unten, rest: o.rest, xeri: o.zaehlung === 'xeri', bluff: o.bluff },
      };
    },

    turn: (state) => (state.phase === 'spiel' || state.phase === 'frage' ? state.turn : null),

    auto(state) {
      if (state.phase === 'nehmen') return { id: 'nehmen', delay: state.take.fire ? 1900 : state.under.some((c) => state.pile.includes(c)) && state.rules.unten !== 'niemand' ? 2300 : 1000 };
      if (state.phase === 'zeigen') return { id: 'zeigen', delay: 1700 }; if (state.phase === 'geben') return { id: 'geben', delay: 700 }; if (state.phase === 'rest') return { id: 'rest', delay: state.pile.length ? 1600 : 500 }; return null;
    },

    legal(state, seat) {
      if (seat !== state.turn) return [];
      if (state.phase === 'frage') return [{ id: 'glauben', label: { de: 'Glaub ich', en: 'I believe it' }, tone: 'green', pace: 1.4 }, { id: 'zweifeln', label: { de: 'Glaub ich nicht', en: 'I doubt it' }, tone: 'red', pace: 1.4 }];
      if (state.phase !== 'spiel') return []; const claim = state.rules.bluff && state.pile.length === 1 && (state.rules.letzte || !final(state, state.hands[seat][0]));
      return state.hands[seat].flatMap((card) => (claim ? [{ id: `leg:${card}`, card, hidden: true, label: { de: 'Offen legen', en: 'Play face up' }, tone: 'gold' }, { id: `bluff:${card}`, card, hidden: true, label: { de: 'Verdeckt: „Pişti!“', en: 'Face down: “Pişti!”' }, tone: 'red' }] : [{ id: `leg:${card}`, card }]));
    },

    apply(state, seat, id, ctx) {
      const [verb, card] = id.split(':');
      if (verb === 'nehmen') { collect(state, ctx); return; }
      if (verb === 'geben') { ctx.emit({ type: 'deal' }); state.hands = state.hands.map(() => state.stock.splice(0, 4)); state.miss.fill(''); state.phase = 'spiel'; return; }
      if (verb === 'rest') { const g = heir(state); if (g !== null && state.pile.length) { state.piles[state.team[g]].push(...state.pile); state.left = { seat: g, n: state.pile.length }; if (state.rules.unten === 'alle') state.seen.fill(true); } state.pile = g === null ? state.pile : []; state.phase = 'ende'; return; }
      if (verb === 'glauben') { const { claim } = state; ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Glaub ich', en: 'I believe it' } }); state.secret.push(claim); fire(state, claim.seat, state.rules.wert, ctx); state.take = { seat: claim.seat, card: claim.card, fire: true, hidden: true }; state.claim = null; state.phase = 'nehmen'; state.turn = claim.seat; return; }
      if (verb === 'zweifeln') { const { claim } = state; claim.points = pisti({ ...state, hands: [[]], rules: { ...state.rules, letzte: true } }, claim.card); claim.by = seat; ctx.emit({ type: 'say', seat, sound: 'knock', text: { de: 'Zeig her!', en: 'Show me!' } }); ctx.emit({ type: 'flip' }); state.phase = 'zeigen'; return; }
      if (verb === 'zeigen') {
        const { claim } = state; const ok = claim.points > 0; const winner = ok ? claim.seat : claim.by; const twice = 2 * (claim.points || state.rules.wert);
        if (ok) fire(state, winner, twice, ctx, jack(claim.card)); else { state.bonus[state.team[winner]] += twice; state.bluffs += 1; ctx.emit({ type: 'bonus', seat: winner, sound: 'lie', value: twice, text: { de: 'Erwischt!', en: 'Caught!' } }); }
        state.take = { seat: winner, card: claim.card, fire: true }; state.turn = claim.seat; state.claim = null; state.phase = 'nehmen'; return;
      }
      if (verb === 'bluff') { state.hands[seat] = drop(state.hands[seat], [card]); state.claim = { seat, card, points: 0 }; ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: 'Pişti!', en: 'Pişti!' } }); state.turn = (seat + 1) % state.hands.length; state.phase = 'frage'; return; }
      const points = pisti(state, card); const take = takes(state, card); if (!take && state.pile.length && !state.miss[seat].includes(top(state)[1])) state.miss[seat] += top(state)[1];   // wer nicht nimmt, hat diesen Wert wohl nicht
      state.hands[seat] = drop(state.hands[seat], [card]); if (!take) { state.pile.push(card); next(state); return; }
      state.take = { seat, card, fire: points > 0 }; state.phase = 'nehmen'; if (points) fire(state, seat, points, ctx, jack(card)); else if (jack(card)) ctx.emit({ type: 'say', seat, sound: 'close', text: { de: 'Bube nimmt alles', en: 'Jack takes all' } });
    },

    explain(state, seat, id) {
      const [verb, card] = id.split(':'); const { pile, rules } = state;
      if (verb === 'glauben') return { de: 'das kann gut stimmen, und Zweifeln würde dann doppelt kosten', en: 'it may well be true, and doubting would then cost double' };
      if (verb === 'zweifeln') return { de: 'das ist unwahrscheinlich, und ein erwischter Bluff bringt dir viel', en: 'it is unlikely, and catching a bluff pays well' };
      if (verb === 'bluff') return card[1] === top(state)[1] ? { de: 'es stimmt ja, und wer zweifelt, zahlt doppelt', en: 'it is true after all, and doubting it costs double' } : { de: 'ein Bluff, der ab und zu durchgeht', en: 'a bluff that works now and then' };
      if (takes(state, card)) { const p = pisti(state, card); if (p) return { de: `ein Pişti, das sind ${p} Punkte`, en: `a pişti, that is ${p} points` }; const v = kit.sum(pile.filter((c) => knows(state, seat, c)), (c) => value(rules, c)); return v ? { de: `im Stapel ${v === 1 ? 'liegt mindestens ein Punkt' : `liegen mindestens ${v} Punkte`}`, en: `there ${v === 1 ? 'is at least one point' : `are at least ${v} points`} in the pile` } : { de: `das bringt dir ${pile.length + 1} Karten`, en: `that gets you ${pile.length + 1} cards` }; }
      if (state.hands[seat].filter((c) => c[1] === card[1]).length > 1) return { de: 'du hast davon noch eine, also können die anderen sie kaum nehmen', en: 'you hold another one, so the others can hardly take it' };
      return pile.length ? { de: 'die kannst du am ehesten entbehren', en: 'that is the one you can spare most easily' } : { de: 'diesen Wert hat der Nächste am ehesten nicht', en: 'the next player is least likely to have this value' };
    },

    view(state, seat) {
      const { phase, pile, team, take, claim, under, rules } = state; const over = phase === 'ende'; const n = state.hands.length; const solo = state.piles.length === n; const peek = peeks(state, seat); const know = (c) => (under.includes(c) && peek) || knows(state, seat, c);
      const zones = state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? sorted(h).map((c) => show(c)) : hide(h.length, `h${i}-`) }));
      const pic = (c, extra) => (know(c) ? show(c, extra) : { id: `?u${under.indexOf(c)}`, face: null, ...extra }); const bottom = pile.filter((c) => under.includes(c)); const apart = bottom.length > 0 && !over && (rules.unten === 'offen' || peek);
      // Die drei ersten Karten liegen offen daneben, wenn man sie sehen darf, sonst verdeckt unter dem Stapel
      if (apart) zones.push({ id: 'unten', kind: 'row', cards: bottom.map((c) => show(c)), label: rules.unten === 'nehmer' ? { de: 'Lagen darunter, nur für dich', en: 'Were underneath, for your eyes only' } : { de: 'Liegen darunter', en: 'Underneath' } });
      const rest = apart ? pile.filter((c) => !under.includes(c)) : pile;
      if (rest.length && !over) zones.push({ id: 'stapel', kind: 'stack', count: pile.length, cards: rest.slice(-4).map((c) => pic(c)), label: phase !== 'spiel' ? undefined : pile.length === 1 ? { de: 'Pişti möglich', en: 'Pişti possible' } : { de: 'Stapel', en: 'Pile' } });
      if (!pile.length && !over) zones.push({ id: 'leer', kind: 'row', keep: true, cards: [], label: { de: 'Der Tisch ist leer', en: 'The table is empty' } });
      if (take?.card) zones.push({ id: 'karte', kind: apart ? 'stack' : 'row', cards: [know(take.card) || take.seat === seat ? show(take.card, { by: take.seat, set: 1 }) : { id: '?bluff', face: null, by: take.seat }] });
      if (claim) zones.push({ id: 'karte', kind: 'row', cards: [phase === 'zeigen' || claim.seat === seat ? show(claim.card, { by: claim.seat }) : { id: '?bluff', face: null, by: claim.seat }], label: { de: 'Pişti?', en: 'Pişti?' } });
      const seats = state.hands.map((h, i) => {
        const badges = []; if (!solo && seat >= 0 && i !== seat && team[i] === team[seat]) badges.push({ text: { de: 'Partner', en: 'partner' }, tone: 'blue' }); const m = state.mine[i]; if (m) badges.push({ text: m > 1 ? `${m} × Pişti` : 'Pişti', tone: 'gold' });
        const k = state.piles[team[i]].length; if (k && (solo || i === seat)) badges.push({ text: { de: `${k} Karten`, en: `${k} cards` }, tone: 'muted' }); return { cards: h.length, badges };
      });
      const facts = []; if (state.goal) state.sum.forEach((x, k) => { const f = seat >= 0 && team[seat] === k ? seat : team.indexOf(k); facts.push({ label: solo ? s(f) : { de: `${s(f)} & Partner`, en: `${s(f)} & partner` }, value: String(x) }); }); facts.push({ label: { de: 'Noch zu geben', en: 'Still to deal' }, value: state.stock.length ? String(state.stock.length) : { de: 'leer', en: 'none' } });
      const l = state.lastTake; const open = l && l.cards.filter((c) => knows(state, seat, c)); const lastTrick = l && open.length ? { winner: l.seat, label: { de: `${l.cards.length} Karten`, en: `${l.cards.length} cards` }, cards: open.map((c) => show(c, { by: l.seat, ...(value(rules, c) ? { note: { de: `${value(rules, c)} ${value(rules, c) > 1 ? 'Punkte' : 'Punkt'}`, en: `${value(rules, c)} ${value(rules, c) > 1 ? 'points' : 'point'}` } } : {}) })) } : null;
      return { phase, prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, ...(lastTrick ? { lastTrick } : {}) };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const { team, piles, rules } = state; const now = score(state); const { by } = now; const duo = piles.length < team.length; const who = (k) => s(team.indexOf(k)); const each = (list) => list.map((x, k) => `${who(k)} ${x}`).join(', ');
      const gain = (v) => { const k = v.map((x, i) => (x ? i : -1)).filter((i) => i >= 0); return k.length ? k.map((i) => `${who(i)} +${v[i]}`).join(', ') : { de: 'niemand', en: 'nobody' }; }; const text = {
        karten: (x) => [`Die meisten Karten: ${each(x.counts)}`, `Most cards: ${each(x.counts)}`], zehn: () => ['Die Karo-Zehn', 'The ten of diamonds'], zwei: () => ['Die Kreuz-Zwei', 'The two of clubs'], asse: (x) => [`Asse: ${each(x.counts)}`, `Aces: ${each(x.counts)}`], buben: (x) => [`Buben: ${each(x.counts)}`, `Jacks: ${each(x.counts)}`],
        bilder: (x) => [`Könige, Damen und Zehnen: ${each(x.counts)}`, `Kings, queens and tens: ${each(x.counts)}`], pisti: (x) => [`Pişti: ${each(x.counts)}${state.bluffs ? ', dazu erwischte Bluffs' : ''}`, `Pişti: ${each(x.counts)}${state.bluffs ? ', plus bluffs caught' : ''}`],
      };
      const lines = now.lines.map((x) => { const [de, en] = text[x.key](x); return { label: { de, en }, value: gain(x.by) }; }); const best = Math.max(...by); const notes = []; if (duo) notes.push({ de: 'Partner zählen immer zusammen, hier steht je Team nur ein Name.', en: 'Partners always count together. Only one name is shown for each team.' });
      if (state.left) notes.push({ de: `Am Ende lag noch etwas auf dem Tisch. ${rules.rest === 'geber' ? 'Das bekommt der Geber' : 'Das bekommt, wer zuletzt genommen hat'}: ${s(state.left.seat)}.`, en: `Some cards were left on the table. ${rules.rest === 'geber' ? 'The dealer gets them' : 'Whoever took last gets them'}: ${s(state.left.seat)}.` }); else if (state.pile.length) notes.push({ de: `Am Ende übrig und für niemanden gezählt: ${state.pile.length} ${state.pile.length === 1 ? 'Karte' : 'Karten'}.`, en: `Left over at the end and counted for nobody: ${state.pile.length} ${state.pile.length === 1 ? 'card' : 'cards'}.` });
      const feats = team.map((t, i) => [state.mine[i] > 1 && 'zwei', state.mine[i] > 2 && 'drei', ['DT.0', 'C2.0'].every((c) => piles[t].includes(c)) && now.lines.some((x) => x.key === 'karten' && x.by[t]) && 'schatz', state.jacks[i] && 'bube', piles[t].filter((c) => c[1] === 'A' || jack(c)).length === 8 && 'alle'].filter(Boolean));   // besondere Erfolge (paket.json, feats)
      return { points: team.map((t) => by[t]), winners: team.map((_, i) => i).filter((i) => by[team[i]] === best), lines, notes, ...(feats.some((f) => f.length) ? { feats } : {}), title: { de: `Die Runde endet ${by.join(' zu ')}`, en: `The round ends ${by.join(' to ')}` }, heads: team.map((t) => (by[t] === 1 ? { de: '1 Punkt', en: '1 point' } : { de: `${by[t] || 'Keine'} Punkte`, en: `${by[t] || 'No'} points` })) };
    },

    /** Tauscht alles, was seat nicht kennt, untereinander: fremde Hände, Stapel, die drei verdeckten Karten und geglaubte Bluffs. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const unknown = [...state.stock, ...state.hands.flatMap((h, i) => (i === seat ? [] : h)), ...state.under.filter((c) => !knows(state, seat, c) && !peeks(state, seat)), ...state.secret.filter((k) => k.seat !== seat).map((k) => k.card), ...(state.claim && state.claim.seat !== seat && state.phase === 'frage' ? [state.claim.card] : [])];
      const pool = kit.shuffle(unknown, rng); const map = new Map(unknown.map((c, i) => [c, pool[i]])); const swap = (c) => map.get(c) ?? c; const all = (list) => list.map(swap);
      x.stock = all(x.stock); x.hands = x.hands.map(all); x.pile = all(x.pile); x.piles = x.piles.map(all); x.under = all(x.under); for (const k of x.secret) k.card = swap(k.card); if (x.claim) x.claim.card = swap(x.claim.card); if (x.take?.card) x.take.card = swap(x.take.card); if (x.lastTake) { x.lastTake.cards = all(x.lastTake.cards); if (x.lastTake.card) x.lastTake.card = swap(x.lastTake.card); } return x;
    },
  };
};
