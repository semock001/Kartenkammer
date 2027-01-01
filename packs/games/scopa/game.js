/*
 * Scopa mit 40 Karten: zu zweit, zu dritt, zu viert und zu sechst, mit Scopone, Scopa bis fünfzehn und Cirulla als Spielarten.
 *
 * state.phase:  spiel → jemand spielt eine Karte
 *               holen → die Karte liegt neben dem, was sie nimmt, dann geht alles weg (auto)
 *               geben → neue Karten vom Stapel (auto)
 *               rest  → am Ende bekommt, wer zuletzt genommen hat, was noch liegt (auto)
 *               ende
 * Gewertet wird je Seite: ein Paar, ein Dreierteam oder ein einzelner Spieler. state.team nennt die Seite je Sitz.
 * state.pick:   { card, sel } eine Handkarte, die mehr als eine Möglichkeit hat, und die dazu schon angetippten Karten
 *
 * captures() sagt, was eine Karte nehmen kann, score() rechnet ab.
 */
export default (kit) => {
  const { show, hide } = kit;
  const ORDER = 'A234567JQK'; const val = (c) => ORDER.indexOf(c[1]) + 1; const sumOf = (cards) => kit.sum(cards, val);
  const PRIMIERA = { 7: 21, 6: 18, A: 16, 5: 15, 4: 14, 3: 13, 2: 12, J: 10, Q: 10, K: 10 };
  const GOLD = 'D7.0'; const KING = 'DK.0'; const WILD = 'H7.0'; const coin = (c) => c[0] === 'D';
  const NAME = { A: ['Ass', 'ace'], J: ['Bube', 'jack'], Q: ['Dame', 'queen'], K: ['König', 'king'] }; const SUIT = { C: ['Kreuz', 'clubs'], S: ['Pik', 'spades'], H: ['Herz', 'hearts'], D: ['Karo', 'diamonds'] };
  const s = (i) => `{s${i}}`; const face = kit.face;
  const word = (c, l) => NAME[c[1]]?.[l] || c[1];
  /** „mit der 7“, „mit dem Buben“ */
  const withCard = (c) => ({ de: c[1] === 'J' ? 'mit dem Buben' : c[1] === 'A' || c[1] === 'K' ? `mit dem ${word(c, 0)}` : `mit der ${word(c, 0)}`, en: `with the ${word(c, 1)}` });
  const list = (words, and) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${and} ${words.at(-1)}`);
  const words = (cards) => ({ de: list(cards.map((c) => word(c, 0)), 'und'), en: list(cards.map((c) => word(c, 1)), 'and') });
  /** Eine einzelne Karte im Satz mit Artikel: „nimmt den Buben“, mehrere ohne: „nimmt 3 und 4“ */
  const taken = (cards) => { const c = cards[0]; return cards.length > 1 ? words(cards) : { de: { J: 'den Buben', K: 'den König', A: 'das Ass' }[c[1]] || `die ${word(c, 0)}`, en: `the ${word(c, 1)}` }; };
  const drop = (cards, gone) => cards.filter((c) => !gone.includes(c));
  const sorted = (cards) => cards.slice().sort((a, b) => val(a) - val(b) || 'CSHD'.indexOf(a[0]) - 'CSHD'.indexOf(b[0]));

  /* ------------------------------------------------------------ Nehmen */
  /** Alle Teilmengen von cards mit der Summe want. Bei hundert ist Schluss, so viele liegen nur in erfundenen Lagen aus. */
  function subsets(cards, want) {
    const out = []; const go = (i, left, got) => { if (!left) { out.push(got); return; } for (let k = i; k < cards.length && out.length < 100; k++) { const v = val(cards[k]); if (v <= left) go(k + 1, left - v, [...got, cards[k]]); } };
    if (want > 0) go(0, want, []); return out;
  }
  /** Was kann diese Karte nehmen? Liste von Kartenlisten, leer heißt: Sie bleibt liegen. */
  function captures(table, card, rules) {
    if (!table.length) return []; const v = val(card); const ace = v === 1 && table.some((c) => val(c) === 1);
    if (v === 1 && rules.ass && !(rules.assass && ace)) return [table.slice()];
    if (rules.art === 'quindici') return subsets(table, 15 - v);
    const same = table.filter((c) => val(c) === v).map((c) => [c]); if (rules.art !== 'cirulla' && same.length && rules.gleich) return same;
    return [...same, ...subsets(table, v).filter((x) => x.length > 1), ...(rules.art === 'cirulla' ? subsets(table, 15 - v) : [])];
  }
  /** Möglichkeiten der gewählten Karte, die zu den schon angetippten Karten passen. */
  const open = (state) => captures(state.table, state.pick.card, state.rules).filter((x) => state.pick.sel.every((c) => x.includes(c)));
  const code = (cards) => cards.map(face).join('+');
  const takes = (state, seat) => state.hands[seat].filter((c) => captures(state.table, c, state.rules).length);
  /** Handkarten, die gerade gehen. Mit der Hausregel „Nehmen ist Pflicht“ nur die, die etwas nehmen, wenn es solche gibt. */
  const playable = (state, seat) => { const t = state.rules.pflicht ? takes(state, seat) : []; return t.length ? t : state.hands[seat]; };
  const over = (state) => !state.stock.length && state.hands.every((h) => !h.length);

  /* ------------------------------------------------------------ Abrechnung */
  const most = (counts) => { const best = Math.max(...counts); return best > 0 && counts.filter((x) => x === best).length === 1 ? counts.indexOf(best) : -1; };
  /** Die beste Karte je Farbe, oder null, wenn eine Farbe fehlt. */
  function primiera(pile) { const best = [...'CSHD'].map((f) => pile.filter((c) => c[0] === f).sort((a, b) => PRIMIERA[b[1]] - PRIMIERA[a[1]])[0]); return best.every(Boolean) ? { cards: best, sum: kit.sum(best, (c) => PRIMIERA[c[1]]) } : null; }
  /** Karo-Karten vom Ass an ohne Lücke. */
  const chain = (pile) => { let n = 0; while (n < 10 && pile.includes(`D${ORDER[n]}.0`)) n += 1; return n; };
  /** Punkte je Seite als Liste von { key, by: [Punkte je Seite], ... }. Dient auch der KI als Maß. */
  function score(state) {
    const { piles, rules } = state; const n = piles.length; const one = (k, v = 1) => piles.map((_, i) => (i === k ? v : 0)); const has = (c) => piles.findIndex((p) => p.includes(c)); const out = [];
    const cards = piles.map((p) => p.length); out.push({ key: 'karten', by: one(most(cards)), counts: cards });
    const coins = piles.map((p) => p.filter(coin).length); out.push({ key: 'muenzen', by: one(most(coins)), counts: coins });
    out.push({ key: 'settebello', by: one(has(GOLD)) });
    if (rules.primiera === 'klassisch') { const best = piles.map(primiera); out.push({ key: 'primiera', by: one(most(best.map((x) => x?.sum || 0))), best }); }
    if (rules.primiera === 'siebenen') { const count = (r) => piles.map((p) => p.filter((c) => c[1] === r).length); const seven = count('7'); const six = count('6'); out.push({ key: 'siebenen', by: one(most(seven.map((x, i) => x * 10 + (x === Math.max(...seven) ? six[i] : 0)))), counts: seven, six }); }
    if (rules.rebello) out.push({ key: 'rebello', by: one(has(KING)) });
    if (rules.napola) { const run = piles.map(chain); const k = run.findIndex((x) => x >= 3); if (k >= 0) out.push({ key: 'napola', by: one(k, run[k]), run: run[k] }); }
    if (rules.grande) { const k = piles.findIndex((p) => ['J', 'Q', 'K'].every((r) => p.includes(`D${r}.0`))); if (k >= 0) out.push({ key: 'grande', by: one(k, 5) }); }
    if (state.extra.some(Boolean)) out.push({ key: 'buona', by: state.extra.slice() });
    out.push({ key: 'scope', by: state.scope.slice() }); return { lines: out, by: Array.from({ length: n }, (_, i) => kit.sum(out, (x) => x.by[i])) };
  }
  /** Punkte, die einer Seite schon jetzt niemand mehr nehmen kann. */
  function safe(state) {
    const { piles, rules } = state; const left = 40 - kit.sum(piles, (p) => p.length); const coinsLeft = 10 - kit.sum(piles, (p) => p.filter(coin).length);
    const ahead = (counts, rest) => counts.map((x, i) => (counts.every((y, j) => j === i || x > y + rest) ? 1 : 0)); const a = ahead(piles.map((p) => p.length), left); const b = ahead(piles.map((p) => p.filter(coin).length), coinsLeft);
    return piles.map((p, i) => { const run = chain(p); return state.scope[i] + state.extra[i] + a[i] + b[i] + (p.includes(GOLD) ? 1 : 0) + (rules.rebello && p.includes(KING) ? 1 : 0) + (rules.napola && run >= 3 ? run : 0) + (rules.grande && ['J', 'Q', 'K'].every((r) => p.includes(`D${r}.0`)) ? 5 : 0); });
  }

  /* ------------------------------------------------------------ Ablauf */
  /** Cirulla und Hausregel: Drei Karten unter zehn zusammen bringen 3 Punkte, drei gleiche 10. Das Blatt liegt dann offen. */
  function declare(state, ctx) {
    if (!state.rules.buona) return;
    state.hands.forEach((h, i) => {
      if (h.length !== 3) return; const rest = state.rules.matta ? h.filter((c) => c !== WILD) : h; const joker = rest.length < 3; const same = rest.every((c) => val(c) === val(rest[0])); const low = sumOf(rest) + (joker ? 1 : 0) < 10;
      if (!same && !low) return; const p = same ? 10 : 3; state.extra[state.team[i]] += p; state.open[i] = true;
      ctx.emit({ type: 'bonus', seat: i, sound: 'announce', value: p, text: same ? { de: 'Drei gleiche!', en: 'Three of a kind!' } : { de: 'Buona!', en: 'Buona!' } });
    });
  }
  function finish(state, why = null) { state.phase = 'ende'; state.pick = null; state.why = why; }
  /** Vorzeitig Schluss? Alle Karo-Karten, oder das Punktziel ist sicher erreicht (am Ende der Runde wird ohnehin abgerechnet). */
  function early(state, ctx, end = false) {
    if (state.rules.kappe) { const k = state.piles.findIndex((p) => p.filter(coin).length === 10); if (k >= 0) { finish(state, 'kappe'); state.hero = k; ctx.emit({ type: 'bonus', seat: state.last, sound: 'big', text: { de: 'Alle zehn Karo!', en: 'All ten diamonds!' } }); return true; } }
    if (state.rules.sofort && state.goal && !end) { const now = safe(state); const k = now.findIndex((x, i) => state.sum[i] + x >= state.goal); if (k >= 0) { finish(state, 'sofort'); state.hero = k; ctx.emit({ type: 'say', seat: state.last ?? state.team.indexOf(k), sound: 'done', text: { de: 'Ich bin am Ziel!', en: 'I have reached the goal!' } }); return true; } }
    return false;
  }
  function next(state) { state.turn = (state.turn + 1) % state.hands.length; state.pick = null; if (state.hands.every((h) => !h.length)) state.phase = state.stock.length ? 'geben' : 'rest'; else state.phase = 'spiel'; }
  function play(state, seat, card, cards, ctx) {
    state.hands[seat] = drop(state.hands[seat], [card]); state.pick = null; if (!state.hands[seat].length) state.open[seat] = false;
    if (!cards) { state.table.push(card); next(state); return; }
    const swept = cards.length === state.table.length; const all = val(card) === 1 && state.rules.ass && (cards.length > 1 || val(cards[0]) !== 1);
    // Die letzte Karte der Runde macht keine Scopa, und ein Ass, das alles nimmt, nur mit der passenden Hausregel
    const sweep = swept && (!over(state) || state.rules.letzte) && (!all || state.rules.ass === 'scopa');
    state.take = { seat, card, cards, sweep }; state.phase = 'holen';
    if (sweep) { state.scope[state.team[seat]] += 1; state.mine[seat] += 1; if (card === GOLD || cards.includes(GOLD)) state.golden[seat] = true; ctx.emit({ type: 'bonus', seat, sound: 'sweep', text: { de: 'Scopa!', en: 'Scopa!' }, value: 1 }); }
  }
  function collect(state, ctx) {
    const { seat, card, cards } = state.take; state.table = drop(state.table, cards); state.piles[state.team[seat]].push(card, ...cards); state.last = seat; state.take = null;
    state.lastTrick = { winner: seat, card, cards }; ctx.emit({ type: 'sound', name: 'trick' }); if (!early(state, ctx)) next(state);
  }

  /* ------------------------------------------------------------- Ansicht */
  const crew = (state) => state.hands.length / state.piles.length;                                       // Köpfe je Seite
  /** Name einer Seite: „Kim“, „Kim & Partner“, „Kim & Team“. Der eigene Sitz steht vorn, wenn er dazugehört. */
  function side(state, k, seat = -1) { const first = seat >= 0 && state.team[seat] === k ? seat : state.team.indexOf(k); const n = crew(state); return n === 1 ? { de: s(first), en: s(first) } : n === 2 ? { de: `${s(first)} & Partner`, en: `${s(first)} & partner` } : { de: `${s(first)} & Team`, en: `${s(first)} & team` }; }

  function prompt(state, seat) {
    const { phase, turn, take, pick } = state; if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'holen') { const c = withCard(take.card); const k = take.cards.length; const w = k > 4 ? { de: `${k} Karten`, en: `${k} cards` } : taken(take.cards); return take.seat === seat ? { de: `Du nimmst ${w.de} ${c.de}`, en: `You take ${w.en} ${c.en}` } : { de: `${s(take.seat)} nimmt ${w.de} ${c.de}`, en: `${s(take.seat)} takes ${w.en} ${c.en}` }; }
    if (phase === 'geben') return { de: 'Neue Karten für alle', en: 'New cards for everyone' };
    if (phase === 'rest') return state.table.length && state.last !== null ? state.last === seat ? { de: 'Du hast zuletzt genommen und bekommst den Rest', en: 'You took last, so the rest is yours' } : { de: `${s(state.last)} hat zuletzt genommen und bekommt den Rest`, en: `${s(state.last)} took last and gets the rest` } : { de: 'Alle Karten sind gespielt', en: 'All cards are played' };
    if (turn !== seat) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (pick) { const c = withCard(pick.card); return pick.sel.length ? { de: 'Und welche noch?', en: 'And which one next?' } : { de: `Was nimmst du ${c.de}?`, en: `What do you take ${c.en}?` }; }
    return { de: 'Du bist dran: Spiel eine Karte', en: 'Your turn: play a card' };
  }
  function tip(state, seat) {
    const { phase, turn, table, rules, pick } = state; if (phase !== 'spiel' || turn !== seat) return null; const hand = state.hands[seat]; const last = hand.length === 1 && !state.stock.length && state.hands.every((h, i) => i === seat || !h.length);
    if (pick) return { de: 'Tipp in der Mitte an, was du haben willst, oder nimm einen Knopf. Karo und Siebenen sind am meisten wert.', en: 'Tap the cards you want in the middle, or use a button. Diamonds and sevens are worth the most.' };
    if (!table.length) return { de: 'Der Tisch ist leer, deine Karte bleibt also liegen. Wer sie danach nimmt, macht eine Scopa.', en: 'The table is empty, so your card stays there. Whoever takes it next scores a scopa.' };
    const sweep = hand.find((c) => captures(table, c, rules).some((x) => x.length === table.length)); const ace = sweep && val(sweep) === 1 && rules.ass === 'nimmt' && table.some((c) => val(c) !== 1);
    if (sweep && !ace && (!last || rules.letzte)) { const c = withCard(sweep); return { de: `Du kannst ${c.de} alles nehmen, was liegt. Das ist eine Scopa und bringt einen Punkt.`, en: `You can take everything on the table ${c.en}. That is a scopa, worth a point.` }; }
    if (!takes(state, seat).length) return rules.art === 'quindici' ? { de: 'Du kommst mit keiner Karte auf 15. Eine bleibt also liegen. Behalte Karo und Siebenen lieber.', en: 'None of your cards makes 15, so one of them stays on the table. Better keep diamonds and sevens.' } : { de: 'Keine deiner Karten nimmt etwas, eine bleibt also liegen. Behalte Karo und Siebenen lieber.', en: 'None of your cards takes anything, so one stays on the table. Better keep diamonds and sevens.' };
    if (rules.art === 'quindici') return { de: 'Deine Karte und die vom Tisch müssen zusammen genau 15 ergeben. Bube 8, Dame 9, König 10.', en: 'Your card and those you take must add up to exactly 15. Jack 8, queen 9, king 10.' };
    if (rules.art === 'cirulla') return { de: 'Nimm den gleichen Wert, eine passende Summe oder was mit deiner Karte 15 ergibt. Ein Ass nimmt alles.', en: 'Take the same value, a matching sum, or whatever makes 15 with your card. An ace takes everything.' };
    return { de: 'Eine Karte nimmt den gleichen Wert oder mehrere, die zusammen so viel ergeben. Bube 8, Dame 9, König 10.', en: 'A card takes the same value, or several that add up to it. Jack 8, queen 9, king 10.' };
  }

  return {
    /* Für ai.js */
    captures, score, val,

    setup(ctx) {
      const n = ctx.players; const o = ctx.options; const art = o.spielart; const cirulla = art === 'cirulla'; const three = art === 'scopa' || art === 'quindici' || cirulla;
      const team = ctx.teams || Array.from({ length: n }, (_, i) => i); const sides = Math.max(...team) + 1; const zero = () => Array(sides).fill(0);
      const each = three ? 3 : art === 'scopone' ? { 2: 9, 3: 12, 4: 9, 6: 6 }[n] : { 2: 10, 3: 13, 4: 10, 6: 6 }[n]; const lying = three || art === 'scopone' ? 4 : { 3: 1, 6: 4 }[n] || 0;
      const rules = {
        art, gleich: o.gleich, pflicht: o.pflicht, ass: cirulla ? 'scopa' : o.ass === 'aus' ? '' : o.ass, assass: cirulla || o.assass, letzte: o.letzte, primiera: o.primiera, rebello: o.rebello, napola: cirulla || o.napola, grande: cirulla || o.grande,
        kappe: cirulla || o.kappe, buona: cirulla || (three && o.buona), matta: cirulla, sofort: o.sofort,
      };
      let stock; let hands; let table;
      do {
        stock = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng); hands = Array.from({ length: n }, () => stock.splice(0, each)); table = stock.splice(0, lying);
      } while (o.koenige && (art === 'scopa' || art === 'scopone') && table.filter((c) => c[1] === 'K').length > 2);   // drei Könige sind kaum wegzubekommen
      ctx.emit({ type: 'deal' });
      const state = {
        phase: 'spiel', turn: (ctx.dealer + 1) % n, dealer: ctx.dealer, hands, each, stock, table, team, piles: Array.from({ length: sides }, () => []), scope: zero(), extra: zero(), mine: Array(n).fill(0), golden: Array(n).fill(false), open: Array(n).fill(false),
        last: null, take: null, pick: null, lastTrick: null, rules, sum: zero().map((_, k) => ctx.totals?.[team.indexOf(k)] || 0), goal: ctx.goal || 0, why: null, hero: null, start: 0,
      };
      if ((cirulla || (art === 'quindici' && o.geber)) && [15, 30].includes(sumOf(table))) {
        const p = sumOf(table) / 15; const d = ctx.dealer; state.start = p; state.scope[team[d]] += p; state.mine[d] += p; state.piles[team[d]].push(...table); state.last = d; state.lastTrick = { winner: d, card: null, cards: table }; state.table = [];
        ctx.emit({ type: 'bonus', seat: d, sound: 'sweep', value: p, text: { de: `${p * 15} auf dem Tisch!`, en: `${p * 15} on the table!` } });
      }
      declare(state, ctx); return state;
    },

    turn: (state) => (state.phase === 'spiel' ? state.turn : null),

    auto(state) {
      if (state.phase === 'holen') return { id: 'holen', delay: state.take.sweep ? 1500 : 1150 };
      if (state.phase === 'geben') return { id: 'geben', delay: 700 };
      if (state.phase === 'rest') return { id: 'rest', delay: state.table.length ? 1500 : 500 };
      return null;
    },

    legal(state, seat) {
      if (state.phase !== 'spiel' || seat !== state.turn) return [];
      const { pick } = state; const out = playable(state, seat).map((card) => (captures(state.table, card, state.rules).length > 1 ? { id: `wahl:${card}`, card, selected: pick?.card === card, pace: 0.8 } : { id: `leg:${card}`, card }));
      if (!pick) return out; const all = open(state);
      for (const card of state.table) if (pick.sel.includes(card) || all.some((x) => x.includes(card))) out.push({ id: `dazu:${card}`, card, selected: pick.sel.includes(card), pace: 0.4 });
      const twin = (c) => state.table.filter((x) => x[1] === c[1]).length > 1;                             // liegen zwei Dreien da, gehört die Farbe dazu
      if (all.length < 6) all.forEach((x, i) => { const name = (l) => x.map((c) => (twin(c) ? l ? `${word(c, 1)} of ${SUIT[c[0]][1]}` : `${SUIT[c[0]][0]}-${word(c, 0)}` : word(c, l))).join(' + '); out.push({ id: `nimm:${code(x)}`, label: { de: name(0), en: name(1) }, tone: i ? 'blue' : 'gold', order: i }); });
      return out;
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':'); const { pick } = state;
      if (verb === 'holen') { collect(state, ctx); return; }
      if (verb === 'geben') { ctx.emit({ type: 'deal' }); state.hands = state.hands.map(() => state.stock.splice(0, state.each)); state.phase = 'spiel'; declare(state, ctx); early(state, ctx); return; }
      if (verb === 'rest') { if (state.last !== null) state.piles[state.team[state.last]].push(...state.table); if (state.table.length) state.lastTrick = { winner: state.last ?? 0, card: null, cards: state.table }; state.left = state.table.length; state.table = []; if (!early(state, ctx, true)) finish(state); return; }
      if (verb === 'leg') { play(state, seat, arg, captures(state.table, arg, state.rules)[0], ctx); return; }
      if (verb === 'wahl') { state.pick = pick?.card === arg ? null : { card: arg, sel: [] }; return; }
      if (verb === 'nimm') { play(state, seat, pick.card, open(state).find((x) => code(x) === arg), ctx); return; }
      pick.sel = pick.sel.includes(arg) ? drop(pick.sel, [arg]) : [...pick.sel, arg]; const all = open(state); if (pick.sel.length && all.length === 1) play(state, seat, pick.card, all[0], ctx);   // passt nur noch eins, geht es gleich weiter
    },

    /** plan: was die KI insgesamt nehmen will, aus plan() in ai.js. */
    explain(state, seat, id, plan) {
      const [verb, arg] = id.split(':'); const { table, rules, pick } = state; const all = verb === 'nimm' || verb === 'dazu' ? null : captures(table, arg, rules);
      if (verb === 'wahl' && pick?.card === arg) return { de: 'eine andere Karte lohnt sich mehr', en: 'another card is worth more' };
      const card = verb === 'nimm' || verb === 'dazu' ? pick.card : arg; const cards = plan?.card === card && plan.cards?.length ? plan.cards : verb === 'nimm' ? open(state).find((x) => code(x) === arg) : all?.[0];
      if (verb === 'dazu' && pick.sel.includes(arg)) return { de: 'die nimmst du besser nicht', en: 'better not take that one' };
      if (!cards?.length) {
        if (!table.length) return { de: 'etwas muss liegen bleiben, und die lässt sich schwer nehmen', en: 'something has to stay, and this one is hard to take' };
        const rest = sumOf(table) + val(card); return rest > 10 && rules.art !== 'quindici' ? { de: 'danach liegt zu viel für eine Scopa', en: 'that leaves too much on the table for a scopa' } : { de: 'die kannst du am ehesten entbehren', en: 'that is the one you can spare most easily' };
      }
      const got = [card, ...cards]; const n = got.filter(coin).length;
      if (cards.length === table.length && !over({ ...state, hands: state.hands.map((h, i) => (i === seat ? drop(h, [card]) : h)) }) && (val(card) > 1 || rules.ass !== 'nimmt')) return { de: 'damit fegst du den Tisch leer', en: 'that sweeps the table clean' };
      if (got.includes(GOLD)) return { de: 'damit gehört dir die Karo-Sieben, ein sicherer Punkt', en: 'that wins you the seven of diamonds, a sure point' };
      if (got.some((c) => c[1] === '7')) return { de: 'Siebenen zählen am meisten für die Primiera', en: 'sevens count most for the primiera' };
      if (n) return n > 1 ? { de: `das sind ${n} Karo-Karten auf einmal`, en: `that is ${n} diamonds at once` } : { de: 'damit bekommst du eine Karo-Karte', en: 'that gets you a diamond' };
      return { de: `das bringt dir ${got.length} Karten`, en: `that gets you ${got.length} cards` };
    },

    view(state, seat) {
      const { phase, take, rules, team } = state; const done = phase === 'ende'; const n = state.hands.length; const holen = phase === 'holen'; const busy = holen ? take.cards : [];
      const pic = (c, extra) => show(c, { ...('JQK'.includes(c[1]) ? { mark: String(val(c)) } : {}), ...extra });                                             // Bildkarten zeigen ihren Wert
      const zones = state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat || state.open[i] ? sorted(h).map((c) => pic(c)) : hide(h.length, `h${i}-`) }));
      for (const c of state.table) zones.push({ id: `m${face(c)}`, kind: 'row', cards: [pic(c, holen ? (busy.includes(c) ? { set: 1 } : { dim: true }) : {})] });
      if (holen) zones.push({ id: 'spiel', kind: 'row', cards: [pic(take.card, { by: take.seat, set: 1 })] });
      if (!state.table.length && !holen && !done) zones.push({ id: 'leer', kind: 'row', keep: true, cards: [], label: { de: 'Der Tisch ist leer', en: 'The table is empty' } });
      const solo = crew(state) === 1;
      const seats = state.hands.map((h, i) => {
        const badges = []; if (!solo && seat >= 0 && i !== seat && team[i] === team[seat]) badges.push({ text: crew(state) === 2 ? { de: 'Partner', en: 'partner' } : { de: 'dein Team', en: 'your team' }, tone: 'blue' });
        const m = state.mine[i]; if (m) badges.push({ text: { de: m > 1 ? `${m} Scope` : '1 Scopa', en: m > 1 ? `${m} scope` : '1 scopa' }, tone: 'gold' }); const k = state.piles[team[i]].length; if (k && (solo || i === seat)) badges.push({ text: { de: `${k} ${k === 1 ? 'Karte' : 'Karten'}`, en: `${k} ${k === 1 ? 'card' : 'cards'}` }, tone: 'muted' });
        return { cards: h.length, badges };
      });
      const facts = []; if (state.goal && state.piles.length < 4) state.sum.forEach((x, k) => facts.push({ label: side(state, k, seat), value: String(x) })); facts.push({ label: { de: 'Stapel', en: 'Stock' }, value: state.stock.length ? String(state.stock.length) : { de: 'leer', en: 'empty' } });
      const l = state.lastTrick; const w = l && words(l.cards);
      const lastTrick = l && { winner: l.winner, label: l.card ? { de: `${w.de} ${withCard(l.card).de}`, en: `${w.en} with the ${word(l.card, 1)}` } : { de: 'Vom Tisch', en: 'From the table' }, cards: [...(l.card ? [show(l.card, { by: l.winner, note: { de: 'gespielt', en: 'played' } })] : []), ...l.cards.map((c) => show(c, { by: l.winner, note: { de: 'genommen', en: 'taken' } }))] };
      const why = {}; if (rules.pflicht && phase === 'spiel' && seat === state.turn) for (const c of drop(state.hands[seat], playable(state, seat))) why[c] = { de: 'Wer etwas nehmen kann, muss nehmen', en: 'If you can take something, you must' };
      return { phase, prompt: prompt(state, seat), tip: tip(state, seat), why, seats, zones, facts, ...(lastTrick ? { lastTrick } : {}) };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const { piles, team, why, rules } = state; const now = score(state); const early1 = why === 'sofort'; const sure = early1 ? safe(state) : null; const by = (sure || now.by).slice(); const S = piles.length;
      if (why === 'kappe') by[state.hero] = Math.max(by[state.hero], state.goal - state.sum[state.hero], 1 + Math.max(...by.map((x, k) => x + state.sum[k])) - state.sum[state.hero]);
      const who = (k) => { const x = s(team.indexOf(k)); return { de: x, en: x }; }; const each = (fn, l) => piles.map((_, k) => `${who(k)[l]} ${fn(k)}`).join(', '); const gain = (v) => { const k = v.map((x, i) => (x ? i : -1)).filter((i) => i >= 0); return k.length ? { de: k.map((i) => `${who(i).de} +${v[i]}`).join(', '), en: k.map((i) => `${who(i).en} +${v[i]}`).join(', ') } : { de: 'niemand', en: 'nobody' }; };
      const lines = []; const add = (de, en, v) => lines.push({ label: { de, en }, value: gain(v) });
      if (early1) add('Schon sicher: Karten, Karo, Karo-Sieben und Scope', 'Already certain: cards, diamonds, seven of diamonds and scope', by); else for (const x of now.lines) {
        if (x.key === 'karten') add(`Die meisten Karten: ${each((k) => x.counts[k], 'de')}`, `Most cards: ${each((k) => x.counts[k], 'en')}`, x.by);
        if (x.key === 'muenzen') add(`Die meisten Karo-Karten: ${each((k) => x.counts[k], 'de')}`, `Most diamonds: ${each((k) => x.counts[k], 'en')}`, x.by);
        if (x.key === 'settebello') add('Settebello, die Karo-Sieben', 'Settebello, the seven of diamonds', x.by);
        if (x.key === 'rebello') add('Re bello, der Karo-König', 'Re bello, the king of diamonds', x.by);
        if (x.key === 'primiera') { if (S < 4) x.best.forEach((b, k) => lines.push({ label: b ? { de: `Primiera ${who(k).de}: ${b.cards.map((c) => word(c, 0)).join(', ')}`, en: `Primiera ${who(k).en}: ${b.cards.map((c) => word(c, 1)).join(', ')}` } : { de: `Primiera ${who(k).de}: Eine Farbe fehlt`, en: `Primiera ${who(k).en}: a suit is missing` }, value: b ? String(b.sum) : '0' })); add('Die beste Primiera', 'The best primiera', x.by); }
        if (x.key === 'siebenen') { const tie = x.counts.filter((c) => c === Math.max(...x.counts)).length > 1; add(`Die meisten Siebenen: ${each((k) => x.counts[k], 'de')}${tie ? `. Sechsen: ${each((k) => x.six[k], 'de')}` : ''}`, `Most sevens: ${each((k) => x.counts[k], 'en')}${tie ? `. Sixes: ${each((k) => x.six[k], 'en')}` : ''}`, x.by); }
        if (x.key === 'napola') add(`Napola: Karo vom Ass bis ${x.run > 7 ? { 8: 'zum Buben', 9: 'zur Dame', 10: 'zum König' }[x.run] : `zur ${x.run}`}`, `Napola: diamonds from the ace up to the ${x.run > 7 ? { 8: 'jack', 9: 'queen', 10: 'king' }[x.run] : x.run}`, x.by);
        if (x.key === 'grande') add('Grande: Bube, Dame und König in Karo', 'Grande: jack, queen and king of diamonds', x.by);
        if (x.key === 'buona') add('Angesagte Blätter (Buona)', 'Declared hands (buona)', x.by);
        if (x.key === 'scope') add('Scope, also leer gefegte Tische', 'Scope, tables swept clean', x.by);
      }
      if (why === 'kappe') lines.push({ label: { de: 'Alle zehn Karo-Karten: Partie gewonnen', en: 'All ten diamonds: game won' }, value: who(state.hero) });
      const best = Math.max(...by); const winners = team.map((_, i) => i).filter((i) => by[team[i]] === best); const pts = (v) => (v === 1 ? { de: '1 Punkt', en: '1 point' } : { de: `${v || 'Keine'} Punkte`, en: `${v || 'No'} points` });
      const notes = []; if (crew(state) > 1) notes.push({ de: 'Partner zählen immer zusammen, hier steht je Team nur ein Name.', en: 'Partners always count together. Only one name is shown for each team.' }); if (state.left && state.last !== null) notes.push({ de: `Am Ende ${state.left === 1 ? 'lag noch eine Karte' : `lagen noch ${state.left} Karten`} da. Die bekommt, wer zuletzt genommen hat: ${s(state.last)}.`, en: `${state.left === 1 ? 'One card was' : `${state.left} cards were`} left at the end. Whoever took last gets ${state.left === 1 ? 'it' : 'them'}: ${s(state.last)}.` });
      if (!early1 && rules.primiera === 'klassisch') notes.push({ de: 'Primiera: Von jeder Farbe zählt die beste Karte. 7 zählt 21, 6 zählt 18, Ass 16, 5 zählt 15, 4 zählt 14, 3 zählt 13, 2 zählt 12, Bilder 10.', en: 'Primiera: your best card of each suit counts. 7 is worth 21, 6 is 18, ace 16, 5 is 15, 4 is 14, 3 is 13, 2 is 12, court cards 10.' });
      const four = now.lines.filter((x) => ['karten', 'muenzen', 'settebello', 'primiera', 'siebenen'].includes(x.key));
      const feats = team.map((t, i) => [!early1 && four.length === 4 && four.every((x) => x.by[t]) && 'vier', state.golden[i] && 'gold', state.mine[i] - (i === state.dealer ? state.start : 0) > 4 && 'fuenf', state.mine[i] - (i === state.dealer ? state.start : 0) > 2 && 'drei', piles[t].filter((c) => c[0] === 'D').length > 7 && 'karo'].filter(Boolean));   // besondere Erfolge (paket.json, feats)
      return {
        points: team.map((t) => by[t]), winners, lines, notes, ...(feats.some((f) => f.length) ? { feats } : {}), ...(why ? { matchOver: true } : {}), heads: team.map((t) => pts(by[t])),
        title: why === 'kappe' ? { de: 'Alle zehn Karo-Karten in einer Runde', en: 'All ten diamonds in one round' } : early1 ? { de: 'Das Punktziel ist erreicht', en: 'The target has been reached' } : { de: `Die Runde endet ${by.join(' zu ')}`, en: `The round ends ${by.join(' to ')}` },
      };
    },

    /** Mischt fremde Hände und den Stapel neu. Genommene Karten hat jeder gesehen, angesagte Blätter liegen offen. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const others = state.hands.map((_, i) => i).filter((i) => i !== seat && !state.open[i]); const pool = kit.shuffle([...others.flatMap((i) => state.hands[i]), ...state.stock], rng);
      for (const i of others) x.hands[i] = pool.splice(0, state.hands[i].length); x.stock = pool; if (seat !== state.turn) x.pick = null; return x;
    },
  };
};
