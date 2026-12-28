/*
 * Cribbage zu zweit, zu dritt und zu viert (dann in Paaren).
 *
 * state.phase:  bieten   → nur mit der Hausregel „Krippe ersteigern“: state.turn bietet oder passt
 *               ablegen  → alle suchen gleichzeitig Karten für die Krippe aus (zu zehnt danach das zweite Blatt)
 *               starter  → die Starterkarte wird aufgedeckt (automatisch)
 *               anlegen  → state.turn legt eine Karte, gezählt wird bis 31. Kann er nicht, sagt der Tisch Go für ihn
 *               raeumen  → 31, Go oder letzte Karte: Die Reihe wird weggelegt (automatisch, mit Pause)
 *               ansagen  → nur beim Selberzählen: state.turn nennt seine Punktzahl
 *               muggins  → ein Gegner darf Übersehenes nennen
 *               zaehlen  → Hände und Krippe werden Schritt für Schritt gezählt (automatisch)
 *               ende
 * Übungen dürfen mit carry.stand (Punkte je Seite) und carry.gleich ('anlegen' oder 'zaehlen') mitten im Spiel beginnen.
 * Punkte gehören einer Seite: zu viert teilen sich Sitz 0 und 2 einen Stand. stand[seite] ist der vordere Stift,
 * zurueck[seite] der hintere. Die Runde endet in dem Moment, in dem jemand das Ziel erreicht (state.am).
 * Beim umgekehrten Cribbage zählt alles genauso, erst result() macht ein Minus daraus.
 */
export default (kit) => {
  const { rank, suit, show, hide, clone } = kit;
  const RANKS = 'A23456789TJQK'; const SUITS = 'CSHD';
  const joker = (c) => c[0] === 'X';
  const pos = (c) => RANKS.indexOf(rank(c));                      // Ass 0 … König 12, Joker -1
  const worth = (p) => Math.min(10, p + 1);
  const num = (c) => SUITS.indexOf(suit(c)) * 13 + pos(c);        // Karte als Zahl 0 bis 51
  const sorted = (cards) => cards.slice().sort((a, b) => (joker(a) - joker(b)) || pos(a) - pos(b) || SUITS.indexOf(suit(a)) - SUITS.indexOf(suit(b)));
  const s_ = (i) => `{s${i}}`; const pkt = (n) => ({ de: n === 1 ? '1 Punkt' : `${n} Punkte`, en: n === 1 ? '1 point' : `${n} points` });
  const LETTER = { T: { de: '10', en: '10' }, J: { de: 'Bube', en: 'jack' }, Q: { de: 'Dame', en: 'queen' }, K: { de: 'König', en: 'king' }, A: { de: 'Ass', en: 'ace' } };
  const word = (p) => LETTER[RANKS[p]] || { de: RANKS[p], en: RANKS[p] };
  const SHORT = { T: { de: '10', en: '10' }, J: { de: 'B', en: 'J' }, Q: { de: 'D', en: 'Q' } }; const short = (p) => SHORT[RANKS[p]] || { de: RANKS[p], en: RANKS[p] };
  const MANY = { de: ['Asse', 'Zweien', 'Dreien', 'Vieren', 'Fünfen', 'Sechsen', 'Siebenen', 'Achten', 'Neunen', 'Zehnen', 'Buben', 'Damen', 'Könige'], en: ['aces', 'twos', 'threes', 'fours', 'fives', 'sixes', 'sevens', 'eights', 'nines', 'tens', 'jacks', 'queens', 'kings'] };
  const COLOR = { C: { de: 'Kreuz', en: 'clubs' }, S: { de: 'Pik', en: 'spades' }, H: { de: 'Herz', en: 'hearts' }, D: { de: 'Karo', en: 'diamonds' } };
  const TONE = ['red', 'blue', 'green'];                           // Farbe der Stifte je Seite
  const COUNT = { de: ['', '', 'zwei', 'drei', 'vier', 'fünf', 'sechs'], en: ['', '', 'two', 'three', 'four', 'five', 'six'] };
  const Cap = (t) => t[0].toUpperCase() + t.slice(1);
  /** Karten je Spielart: wie viele gibt es, wie viele gehen in die Krippe, wie viele ins zweite Blatt? */
  const DEAL = { 5: { n: 5, weg: 2 }, 6: { n: 6, weg: 2 }, 7: { n: 7, weg: 2 }, 10: { n: 10, weg: 2, zweit: 4 } };

  /* ------------------------------------------------------------ Zählen */
  const N = new Uint8Array(13); const WAYS = new Uint16Array(16);
  /** Fünfzehnen, Paare und Folgen in einer Liste von Kartenzahlen. */
  function core(cards, extra = -1) {
    N.fill(0); WAYS.fill(0); WAYS[0] = 1; let p = 0; const len = cards.length + (extra >= 0 ? 1 : 0);
    for (let i = 0; i < len; i++) { const r = (i < cards.length ? cards[i] : extra) % 13; p += 2 * N[r]++; const v = r > 8 ? 10 : r + 1; for (let k = 15; k >= v; k--) WAYS[k] += WAYS[k - v]; }
    p += 2 * WAYS[15]; let run = 0; let times = 1;
    for (let r = 0; r <= 13; r++) { const n = r < 13 ? N[r] : 0; if (n) { run++; times *= n; } else { if (run > 2) p += run * times; run = 0; times = 1; } }
    return p;
  }
  /** Punkte eines Blatts aus Kartenzahlen, schnell. start -1: noch kein Starter. */
  function points(cards, start, crib, rules) {
    let p = core(cards, start); if (!cards.length) return p; const s = (cards[0] / 13) | 0;
    if (rules.farbe !== 'keine' && cards.length > 2 && cards.every((c) => ((c / 13) | 0) === s)) { if (start >= 0 && ((start / 13) | 0) === s) p += cards.length + 1; else if (!crib || rules.farbe === 'krippe') p += cards.length; }
    if (rules.nob && start >= 0) { const t = (start / 13) | 0; for (const c of cards) if (c === t * 13 + 10) p += 1; }
    return p;
  }
  /** Joker werden zu der Karte, die am meisten bringt. Nie zu einer, die schon im Blatt oder als Starter liegt. */
  function fill(cards, start, crib, rules) {
    const real = cards.filter((c) => !joker(c)).map(num); const wild = cards.filter(joker); if (!wild.length) return {};
    const st = num(start); const used = new Set([...real, st]); let best = -1; let pick = [];
    const go = (list, from, chosen) => { if (chosen.length === wild.length) { const p = points(list, st, crib, rules); if (p > best) { best = p; pick = chosen; } return; } for (let c = from; c < 52; c++) if (!used.has(c)) go([...list, c], c + 1, [...chosen, c]); };
    go(real, 0, []); return Object.fromEntries(wild.map((c, i) => [c, pick[i]]));
  }
  /** Alle Punkte eines Blatts, einzeln in der Reihenfolge, in der man sie am Tisch vorzählt. */
  function count(cards, start, crib, rules) {
    const as = fill(cards, start, crib, rules); const list = sorted([...cards, start].map((c) => c)).map((c) => { const k = joker(c) ? as[c] : num(c); return { c, r: k % 13, s: (k / 13) | 0, k }; }).sort((a, b) => a.r - b.r || a.k - b.k);
    const out = []; const add = (art, group, p, text) => out.push({ art, cards: group.map((x) => x.c), p, text });
    const sets = []; for (let m = 1; m < 1 << list.length; m++) { const g = list.filter((_, i) => m >> i & 1); if (kit.sum(g, (x) => worth(x.r)) === 15) sets.push(g); }
    sets.sort((a, b) => a.length - b.length || b[b.length - 1].r - a[a.length - 1].r);
    for (const g of sets) { const say = (l) => g.slice().reverse().map((x) => word(x.r)[l]).join(' + '); add('15', g, 2, { de: `${say('de')} ist 15`, en: `${say('en')} makes 15` }); }
    for (let r = 0; r < 13; r++) { const g = list.filter((x) => x.r === r); const n = g.length; if (n > 1) add('paar', g, n * (n - 1), n === 2 ? { de: `Ein Paar ${MANY.de[r]}`, en: `A pair of ${MANY.en[r]}` } : n === 3 ? { de: `Drilling: drei ${MANY.de[r]}, also drei Paare`, en: `Three ${MANY.en[r]}, that is three pairs` } : { de: `${Cap(COUNT.de[n] || String(n))} ${MANY.de[r]}: sechs Paare`, en: `${Cap(COUNT.en[n] || String(n))} ${MANY.en[r]}: six pairs` }); }
    for (let r = 0; r < 13; r++) {
      if (!list.some((x) => x.r === r) || list.some((x) => x.r === r - 1)) continue; let to = r; while (list.some((x) => x.r === to + 1)) to++; if (to - r < 2) continue;
      const walk = (k, g) => { if (k > to) { add('folge', g, g.length, { de: `Folge: ${g.map((x) => word(x.r).de).join(', ')}`, en: `Run: ${g.map((x) => word(x.r).en).join(', ')}` }); return; } for (const x of list) if (x.r === k) walk(k + 1, [...g, x]); }; walk(r, []);
    }
    const own = list.filter((x) => x.c !== start); const st = list.find((x) => x.c === start);
    if (rules.farbe !== 'keine' && own.length > 2 && own.every((x) => x.s === own[0].s)) { const all = own[0].s === st.s; const g = all ? list : own; if (all || !crib || rules.farbe === 'krippe') add('farbe', g, g.length, { de: `${Cap(COUNT.de[g.length])} Karten in ${COLOR[SUITS[g[0].s]].de}`, en: `${Cap(COUNT.en[g.length])} cards in ${COLOR[SUITS[g[0].s]].en}` }); }
    if (rules.nob) for (const x of own) if (x.r === 10 && x.s === st.s) add('nob', [x.c === start ? st : x], 1, { de: `Der Bube passt zur Farbe des Starters (${COLOR[SUITS[st.s]].de})`, en: `The jack matches the starter's suit (${COLOR[SUITS[st.s]].en})` });
    return out;
  }
  /** Was bringt die letzte Karte einer Reihe beim Anlegen? ranks: Höhen 0 bis 12, sum: der Zähler danach. */
  function pegging(ranks, sum) {
    const n = ranks.length; const last = ranks[n - 1]; let same = 1; while (same < n && ranks[n - 1 - same] === last) same++;
    let run = 0; for (let k = 3; k <= Math.min(n, 13); k++) { let bits = 0; let lo = 13; let hi = -1; for (let i = n - k; i < n; i++) { bits |= 1 << ranks[i]; if (ranks[i] < lo) lo = ranks[i]; if (ranks[i] > hi) hi = ranks[i]; } if (hi - lo === k - 1 && bits === ((1 << k) - 1) << lo) run = k; }
    return { fifteen: sum === 15 ? 2 : 0, full: sum === 31 ? 2 : 0, pair: same * (same - 1), same, run };
  }
  const gain = (ranks, sum) => { const g = pegging(ranks, sum); return g.fifteen + g.full + g.pair + g.run; };
  /** So viel kann ein Blatt aus n Handkarten und dem Starter höchstens zählen. */
  const MOST = { 3: 20, 4: 29, 5: 46 };

  /* ------------------------------------------------------------ Punkte und Stifte */
  const seats = (state) => state.side.map((_, i) => i); const mates = (state, a, b) => state.side[a] === state.side[b];
  const after = (state, seat, k = 1) => (seat + k) % state.side.length;
  /** Wie viele von n Punkten darf die Seite noch stecken? peg: beim Anlegen (nicht beim Zählen der Hände). */
  function allowed(state, side, n, peg) {
    const { linie } = state.rules; if (!state.goal) return n; const room = state.goal - state.stand[side];
    if (linie === 'genau') return n > room ? 0 : n; return Math.min(n, linie === 'anlegen' && !peg ? Math.max(0, room - 1) : room);
  }
  /** Steckt n Punkte. Ist damit jemand am Ziel, ist die Runde sofort vorbei. */
  function peg(state, seat, n, book, ctx, text, sound) {
    const side = state.side[seat]; if (n > 0) { state.zurueck[side] = state.stand[side]; state.stand[side] += n; state.konto[seat][book] += n; }
    if (text) ctx.emit({ type: 'bonus', seat, sound: sound || 'peg', text, ...(n ? { value: n } : {}) });
    if (state.goal && state.stand[side] >= state.goal) { state.am = side; state.phase = 'ende'; state.turn = null; return true; }
    return false;
  }
  const rivals = (state, seat) => { const out = []; for (let k = 1; k < state.side.length; k++) { const s = after(state, seat, k); if (!mates(state, s, seat) && !out.some((x) => mates(state, x, s))) out.push(s); } return out; };

  /* ------------------------------------------------------------ Anlegen */
  const value = (c) => (joker(c) ? 1 : worth(pos(c)));
  const fits = (state, seat) => state.hands[seat].filter((c) => state.count + value(c) <= 31);
  const ranksOf = (state) => state.reihe.map((x) => x.r);

  function lay(state, seat, card, r, ctx) {
    state.hands[seat] = state.hands[seat].filter((c) => c !== card); state.count += worth(r); state.reihe.push({ seat, card, r, sum: state.count }); state.letzter = seat;
    const g = pegging(ranksOf(state), state.count); const empty = state.hands.every((h) => !h.length); const parts = []; const say = (de, en) => parts.push({ de, en });
    if (g.fifteen) say('Fünfzehn', 'Fifteen'); if (g.full) say('Einunddreißig', 'Thirty-one'); if (g.same > 1) say(...(g.same === 2 ? ['Paar', 'Pair'] : g.same === 3 ? ['Drilling', 'Three of a kind'] : [g.same === 4 ? 'Vierling' : 'Fünfling', g.same === 4 ? 'Four of a kind' : 'Five of a kind'])); if (g.run) say(`Folge von ${g.run}`, `Run of ${g.run}`);
    let n = g.fifteen + g.full + g.pair + g.run; if (empty && !g.full && state.rules.letzte) { n += 1; say('Letzte Karte', 'Last card'); }
    if (n) { const real = allowed(state, state.side[seat], n, true); const text = { de: parts.map((p) => p.de).join(', '), en: parts.map((p) => p.en).join(', ') }; if (peg(state, seat, real, 'anlegen', ctx, text, g.full || n > 4 ? 'announce' : 'pair')) return; } else ctx.emit({ type: 'say', seat, sound: 'card', text: String(state.count) });
    if (state.count === 31 || empty) { state.phase = 'raeumen'; state.turn = null; return; }
    onward(state, seat, ctx);
  }
  /** Wer ist als Nächster dran? Ist niemand mehr übrig, der legen kann, gibt es einen Punkt für die letzte Karte. */
  function onward(state, seat, ctx) {
    for (let k = 1; k <= state.side.length; k++) {
      const s = after(state, seat, k); if (state.go[s] || !state.hands[s].length) continue;
      if (s === state.letzter && !fits(state, s).length) break; state.turn = s; return;
    }
    if (state.rules.letzte && peg(state, state.letzter, allowed(state, state.side[state.letzter], 1, true), 'anlegen', ctx, { de: 'Letzte Karte', en: 'Last card' })) return;
    state.phase = 'raeumen'; state.turn = null;
  }
  function sweep(state, ctx) {
    state.alt.push(...state.reihe.map(({ seat, card }) => ({ seat, card }))); state.reihe = []; state.count = 0; state.go = state.go.map(() => false);
    if (state.hands.every((h) => !h.length) || state.rules.einmal) { startCount(state, ctx); return; }
    state.phase = 'anlegen'; for (let k = 1; k <= state.side.length; k++) { const s = after(state, state.letzter, k); if (state.hands[s].length) { state.turn = s; return; } }
  }

  /* ------------------------------------------------------------ Hände zählen */
  function startCount(state, ctx) {
    state.turn = null; if (state.rules.nurAnlegen) { state.phase = 'ende'; return; }
    state.hands = state.blatt.map((h) => sorted(h)); const n = state.side.length; let order = Array.from({ length: n }, (_, i) => after(state, state.dealer, i + 1));
    if (n === 4 && state.rules.paarweise) order = [...order.filter((s) => !mates(state, s, state.dealer)), ...order.filter((s) => mates(state, s, state.dealer))];
    const list = order.flatMap((seat) => [{ seat, art: 'hand' }, ...(state.zweit[seat].length ? [{ seat, art: 'zweit' }] : [])]); list.push({ seat: state.krippe, art: 'krippe' });
    state.z = { list, i: -1 }; nextHand(state, ctx);
  }
  const cardsOf = (state, { seat, art }) => (art === 'krippe' ? state.crib : art === 'zweit' ? state.zweit[seat] : state.blatt[seat]);
  function nextHand(state) {
    const { z } = state; z.i += 1; if (z.i >= z.list.length) { state.phase = 'ende'; state.turn = null; return; }
    const now = z.list[z.i]; const cards = sorted(cardsOf(state, now)); const steps = count(cards, state.starter, now.art === 'krippe', state.rules); const sum = kit.sum(steps, (x) => x.p);
    Object.assign(z, { cards, steps, sum, k: -1, shown: 0, rest: allowed(state, state.side[now.seat], sum, false), said: null, found: null, nur: false, queue: [] });
    if (now.art !== 'krippe') state.best[now.seat] = Math.max(state.best[now.seat], sum); else state.best[now.seat] = Math.max(state.best[now.seat], sum);
    if (state.rules.selbst) { state.phase = 'ansagen'; state.turn = now.seat; } else state.phase = 'zaehlen';
  }
  const book = (state) => (state.z.list[state.z.i].art === 'krippe' ? 'krippe' : 'hand');
  /** Der nächste Schritt beim Vorzählen. */
  function step(state, ctx) {
    const { z } = state; const { seat } = z.list[z.i]; z.k += 1;
    if (z.k >= Math.max(1, z.steps.length)) { nextHand(state, ctx); return; }
    if (!z.steps.length) { ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Nichts', en: 'Nothing' } }); return; }
    const s = z.steps[z.k]; z.shown += s.p; if (z.nur) { ctx.emit({ type: 'sound', name: 'peg' }); return; }
    const n = Math.min(s.p, z.rest); z.rest -= n; peg(state, seat, n, book(state), ctx, n ? '' : null);
  }
  /** Selbst gezählt: Angesagtes stecken, Übersehenes verteilen, dann zeigen, was es wirklich war. */
  function settle(state, ctx) {
    const { z } = state; const { seat } = z.list[z.i]; const right = Math.min(z.said, z.sum); state.turn = null; state.phase = 'zaehlen';
    if (right && peg(state, seat, allowed(state, state.side[seat], right, false), book(state), ctx, pkt(right))) return;
    if (z.found && peg(state, z.found.seat, allowed(state, state.side[z.found.seat], z.found.n, false), 'extra', ctx, 'Muggins', 'announce')) return;
    if (z.said > z.sum && state.rules.strafe) for (const o of rivals(state, seat)) if (peg(state, o, allowed(state, state.side[o], z.said - z.sum, false), 'extra', ctx, { de: 'Zu viel gezählt', en: 'Overcounted' }, 'announce')) return;
    z.nur = true; z.k = z.said === z.sum ? z.steps.length - 1 : -1; if (z.said === z.sum) z.shown = z.sum;
  }

  /* ------------------------------------------------------------ Texte */
  const whose = (state, i, seat) => { const { seat: o, art } = state.z.list[i]; const mine = o === seat; if (art === 'krippe') return mine ? { de: 'Deine Krippe', en: 'Your crib' } : { de: `Krippe von ${s_(o)}`, en: `Crib of ${s_(o)}` }; const two = art === 'zweit'; return mine ? { de: two ? 'Dein zweites Blatt' : 'Deine Hand', en: two ? 'Your second hand' : 'Your hand' } : { de: `${two ? 'Zweites Blatt' : 'Hand'} von ${s_(o)}`, en: `${two ? 'Second hand' : 'Hand'} of ${s_(o)}` }; };
  const cribOf = (state, seat) => (state.krippe === seat ? { de: 'deine Krippe', en: 'your crib' } : { de: `die Krippe von ${s_(state.krippe)}`, en: `the crib of ${s_(state.krippe)}` });
  const toLay = (state, seat) => (state.schritt[seat] ? state.plan.zweit : state.plan.weg);

  function prompt(state, seat) {
    const { phase, turn, z } = state; const mine = turn === seat;
    if (phase === 'ende') return state.am != null ? { de: 'Das Ziel ist erreicht', en: 'Somebody has reached the goal' } : { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'bieten') { const { hoch } = state.gebot; return mine ? hoch ? { de: `${s_(state.gebot.seat)} bietet ${hoch}. Gehst du mit?`, en: `${s_(state.gebot.seat)} bids ${hoch}. Will you go higher?` } : { de: 'Was ist dir die Krippe wert?', en: 'What is the crib worth to you?' } : { de: `${s_(turn)} überlegt, ob die Krippe mehr wert ist`, en: `${s_(turn)} is thinking about a bid for the crib` }; }
    if (phase === 'ablegen') {
      if (seat < 0 || state.fertig[seat]) return { de: 'Die anderen suchen noch Karten aus', en: 'The others are still choosing cards' };
      const need = toLay(state, seat) - state.wahl[seat].length; const c = cribOf(state, seat); const n = { de: ['', 'eine Karte', 'zwei Karten', 'drei Karten', 'vier Karten'][need], en: ['', 'one card', 'two cards', 'three cards', 'four cards'][need] };
      if (state.schritt[seat]) return need ? { de: `Such ${n.de} für dein zweites Blatt aus`, en: `Choose ${n.en} for your second hand` } : { de: 'Mit den übrigen vier spielst du', en: 'You play with the other four' };
      if (need) return { de: `Leg ${n.de} in ${c.de}`, en: `Put ${n.en} into ${c.en}` };
      const keep = state.hands[seat].filter((x) => !state.wahl[seat].includes(x)); if (state.plan.zweit || keep.some(joker)) return { de: 'Diese gehen in die Krippe', en: 'These go into the crib' };
      const p = points(keep.map(num), -1, false, state.rules); return p ? { de: `Was du behältst, ist schon ${pkt(p).de} wert`, en: `What you keep is already worth ${pkt(p).en}` } : { de: 'Was du behältst, zählt ohne Starter noch nichts', en: 'What you keep scores nothing without the starter' };
    }
    if (phase === 'starter') return { de: 'Jetzt wird der Starter aufgedeckt', en: 'Now the starter is turned up' };
    if (phase === 'raeumen') return state.count === 31 ? { de: 'Genau 31! Es geht wieder bei null los', en: 'Exactly 31! The count starts again at zero' } : { de: `Punkt für die letzte Karte: ${state.letzter === seat ? 'du' : s_(state.letzter)}`, en: `Point for the last card: ${state.letzter === seat ? 'you' : s_(state.letzter)}` };
    if (phase === 'anlegen') {
      if (!fits(state, turn).length) return mine ? { de: 'Nichts passt mehr: Du sagst „Go“', en: 'Nothing fits any more: you say “Go”' } : { de: `${s_(turn)} kann nicht mehr`, en: `${s_(turn)} cannot play` };
      if (!mine) return { de: `${s_(turn)} ist dran`, en: `${s_(turn)} to play` };
      return state.count ? { de: `Du bist dran: Es steht ${state.count}`, en: `Your turn: the count is ${state.count}` } : { de: 'Du fängst an: Leg eine Karte', en: 'You lead: play a card' };
    }
    const now = z.list[z.i]; const who = whose(state, z.i, seat);
    if (phase === 'ansagen') return mine ? { de: `${who.de}: Wie viele Punkte sind das?`, en: `${who.en}: how many points is that?` } : { de: `${s_(turn)} zählt`, en: `${s_(turn)} is counting` };
    if (phase === 'muggins') return mine ? { de: `${s_(now.seat)} zählt ${z.said}. Stimmt das?`, en: `${s_(now.seat)} counts ${z.said}. Is that right?` } : { de: `${s_(turn)} rechnet nach`, en: `${s_(turn)} is checking` };
    if (z.nur && z.k >= z.steps.length - 1 && z.said === z.sum) return now.seat === seat ? { de: `Richtig gezählt: ${pkt(z.sum).de}`, en: `Counted correctly: ${pkt(z.sum).en}` } : { de: `${s_(now.seat)} zählt richtig: ${pkt(z.sum).de}`, en: `${s_(now.seat)} counts correctly: ${pkt(z.sum).en}` };
    if (z.k < 0) return z.nur ? { de: `Angesagt ${z.said}, richtig sind ${z.sum}`, en: `Called ${z.said}, the right count is ${z.sum}` } : { de: `${who.de} wird gezählt`, en: `Counting: ${who.en}` };
    if (!z.steps.length) return { de: `${who.de}: keine Punkte`, en: `${who.en}: no points` };
    const s = z.steps[z.k]; return { de: `${s.text.de}: ${pkt(s.p).de}`, en: `${s.text.en}: ${pkt(s.p).en}` };
  }

  function tip(state, seat) {
    const { phase, rules } = state; if (seat < 0) return null; const mine = state.krippe === seat; const ours = mates(state, state.krippe, seat);
    if (phase === 'bieten') return { de: 'Die Krippe bringt im Schnitt vier bis fünf Punkte. Dein Gebot bekommen aber deine Gegner.', en: 'A crib is worth four to five points on average. But your opponents score whatever you bid.' };
    if (phase === 'ablegen') {
      if (state.fertig[seat]) return null; if (state.schritt[seat]) return { de: 'Beide Blätter werden am Ende gezählt, ausgespielt wird nur das andere.', en: 'Both hands are counted at the end, but you only play the other one.' };
      if (rules.lowball) return { de: 'Punkte sind hier schlecht. Behalte Karten, die nicht zusammenpassen.', en: 'Points are bad here. Keep cards that do not go together.' };
      if (rules.nurAnlegen) return { de: 'Hände zählen heute nicht. Behalte kleine und verschiedene Karten, damit kommst du beim Anlegen weit.', en: 'Hands do not count today. Keep small and varied cards, they serve you well in the play.' };
      return ours ? { de: `Behalte Fünfzehnen, Paare und Folgen. Auch die Krippe zählt am Ende für ${mine ? 'dich' : 'euch'}.`, en: `Keep fifteens, pairs and runs. The crib counts for ${mine ? 'you' : 'your side'} at the end as well.` } : { de: 'Behalte Fünfzehnen, Paare und Folgen. Die Krippe zählt für andere: Leg keine Fünf und kein Paar hinein.', en: 'Keep fifteens, pairs and runs. The crib counts for somebody else: do not give away a five or a pair.' };
    }
    if (phase === 'anlegen' && state.turn === seat) {
      const ok = fits(state, seat); if (!ok.length) return { de: 'Wer nicht mehr unter 31 bleiben kann, sagt „Go“. Die anderen legen weiter, solange es geht.', en: 'If you cannot stay within 31, you say “Go”. The others go on as long as they can.' };
      const hit = ok.some((c) => !joker(c) && gain([...ranksOf(state), pos(c)], state.count + value(c)) > 0);
      if (rules.lowball) return hit ? { de: 'Vorsicht: Eine deiner Karten bringt gerade Punkte.', en: 'Careful: one of your cards scores right now.' } : { de: 'Punkte gibt es für genau 15 oder 31, Paare und Folgen. Hier willst du keine.', en: 'Exactly 15 or 31, pairs and runs score. You do not want any of them here.' };
      if (hit) return { de: 'Schau genau hin: Mindestens eine deiner Karten bringt jetzt Punkte.', en: 'Look closely: at least one of your cards scores right now.' };
      if (!state.count) return { de: 'Fang am besten mit einer Karte unter fünf an. Dann kann niemand sofort 15 machen.', en: 'A card below five is the best lead. Then nobody can make 15 straight away.' };
      return { de: 'Punkte gibt es für genau 15 oder 31, für gleiche Karten und für Folgen wie 4, 5, 6.', en: 'You score for exactly 15 or 31, for equal cards and for runs such as 4, 5, 6.' };
    }
    if (phase === 'ansagen' && state.turn === seat) return { de: 'Zähl der Reihe nach: alle Fünfzehnen, dann Paare, Folgen, vier gleiche Farben und den Buben.', en: 'Count in order: all fifteens, then pairs, runs, four of one suit and the jack.' };
    if (phase === 'muggins' && state.turn === seat) return { de: 'Findest du mehr Punkte, nenn die richtige Summe. Was übersehen wurde, gehört dann dir.', en: 'If you find more points, name the right total. Whatever was missed is then yours.' };
    return null;
  }

  /* ------------------------------------------------------------ Ergebnis */
  /** Wie viele Spiele ist ein Sieg wert? Skunk: Der Verlierer steht mehr als 30 Punkte vor dem Ziel, Double Skunk mehr als 60. */
  const lines_ = (goal) => ({ skunk: goal - 30, double: goal > 60 + 30 ? goal - 60 : 0 });
  function weight(rules, goal, low) { if (rules.skunk === 'aus') return 1; const l = lines_(goal); if (low < l.double && rules.skunk !== 'einfach') return rules.skunk === 'vierfach' ? 4 : 3; return low < l.skunk ? 2 : 1; }

  /** Gewonnene Spiele mit Namen, zu viert beide Partner. */
  const score = (state, wins, l) => wins.map((n, i) => `${seats(state).filter((s) => state.side[s] === i).map(s_).join(l === 'de' ? ' und ' : ' and ')} ${n}`).join(', ');

  function result(state) {
    if (state.phase !== 'ende') return null;
    const { rules, side, stand } = state; const sign = rules.lowball ? -1 : 1; const got = side.map((s) => stand[s] - state.start[s]); const all = seats(state);
    const parts = (k, l) => [['anlegen', 'Anlegen', 'play'], ['hand', 'Hand', 'hand'], ['krippe', 'Krippe', 'crib'], ['extra', 'Extra', 'extra']].filter(([id]) => k[id]).map(([id, de, en]) => `${l === 'de' ? de : en} ${k[id]}`).join(', ');
    const lines = all.map((i) => { const k = state.konto[i]; const n = k.anlegen + k.hand + k.krippe + k.extra; return { label: n ? { de: `${s_(i)}: ${parts(k, 'de')}`, en: `${s_(i)}: ${parts(k, 'en')}` } : { de: `${s_(i)}: keine Punkte`, en: `${s_(i)}: no points` }, value: String(n) }; });
    const base = { points: got.map((n) => (n ? sign * n : 0)), lines, carry: { siege: state.siege, pay: state.pay, zurueck: state.zurueck } }; const notes = []; const feats = all.map((i) => [state.best[i] >= 12 && 'zwoelf', state.best[i] >= 20 && 'zwanzig', state.konto[i].krippe >= 10 && 'krippe', state.konto[i].anlegen >= 8 && 'anlegen'].filter(Boolean));
    if (state.am == null) {
      const lead = sign > 0 ? Math.max(...stand) : Math.min(...stand); const top = all.filter((i) => stand[side[i]] === lead); const most = sign > 0 ? Math.max(...got) : Math.min(...got); const even = stand.every((x) => x === lead);
      return { ...base, ...(feats.some((f) => f.length) ? { feats } : {}), winners: all.filter((i) => got[i] === most), title: even ? { de: 'Gleichstand auf dem Brett', en: 'Level on the board' } : { de: `Vorn: ${top.map(s_).join(' und ')}`, en: `In the lead: ${top.map(s_).join(' and ')}` }, heads: all.map((i) => pkt(got[i])) };
    }
    const lead = sign > 0 ? state.goal : Math.min(...stand); const winners = all.filter((i) => stand[side[i]] === lead); const others = stand.filter((_, i) => i !== side[winners[0]]);
    const w = weight(rules, state.goal, sign > 0 ? Math.max(...others) : lead); const wins = state.siege.map((n, i) => n + (winners.some((x) => side[x] === i) ? w : 0)); const final = wins.some((n) => n >= rules.satz);
    if (w > 1) { for (const i of winners) feats[i].push('skunk'); notes.push(w === 2 ? { de: `Skunk: Unter ${lines_(state.goal).skunk} Punkten geblieben, der Sieg zählt doppelt.`, en: `Skunk: a score below ${lines_(state.goal).skunk} at the end, so the win counts twice.` } : { de: `Double Skunk: Unter ${lines_(state.goal).double} Punkten geblieben, der Sieg zählt ${w === 3 ? 'dreifach' : 'vierfach'}.`, en: `Double skunk: a score below ${lines_(state.goal).double} at the end, so the win counts ${w === 3 ? 'three' : 'four'} times.` }); }
    if (rules.satz > 1) notes.push({ de: `Gewonnene Spiele: ${score(state, wins, 'de')}. Wer zuerst ${rules.satz} hat, gewinnt die Partie.`, en: `Games won: ${score(state, wins, 'en')}. The first to ${rules.satz} wins the match.` });
    const mean = (i) => { const o = stand.filter((_, k) => k !== side[i]); return kit.sum(o) / o.length; }; const pay = all.map((i) => state.pay[i] + Math.round(sign * (stand[side[i]] - mean(i)) * w)); const names = (l) => winners.map(s_).join(l === 'de' ? ' und ' : ' and ');
    const last = all.map((_, k) => after(state, state.dealer, k + 1)).filter((i) => !winners.includes(i)).sort((a, b) => sign * (stand[side[a]] - stand[side[b]]))[0];   // Verlierer gibt: der am weitesten hinten steht
    return {
      ...base, ...(feats.some((f) => f.length) ? { feats } : {}), winners, notes, title: rules.lowball ? { de: `Am wenigsten Punkte: ${names('de')}`, en: `Fewest points: ${names('en')}` } : { de: `Ziel erreicht: ${names('de')}`, en: `Reached the goal: ${names('en')}` },
      heads: all.map((i) => (winners.includes(i) ? { de: 'Spiel gewonnen!', en: 'You win this game!' } : { de: 'Spiel verloren', en: 'You lose this game' })), matchOver: final, ...(final ? { pay } : { reset: true, carry: { siege: wins, pay }, ...(rules.verlierer && last != null ? { nextDealer: last } : {}) }),
    };
  }

  return {
    /* Für ai.js und die Tests */
    points, core, count, pegging, gain, num, worth, DEAL, MOST, weight, RANKS,

    setup(ctx) {
      const o = ctx.options; const n = ctx.players; const plan = n === 2 ? DEAL[o.karten] : { n: 5, weg: 1 }; const side = Array.from({ length: n }, (_, i) => (n === 4 ? i % 2 : i)); const count_ = n === 4 ? 2 : n; const zero = () => side.map(() => 0);
      const rules = {
        lowball: o.lowball, nurAnlegen: o.nurAnlegen, linie: o.linie, skunk: o.skunk, satz: o.satz, verlierer: o.verlierer, letzte: o.letzte, farbe: o.farbe, nob: o.nob, heels: o.heels, paarweise: o.reihenfolge === 'paare',
        einmal: n === 2 && o.karten === 5 && o.einmal, selbst: o.zaehlen !== 'tisch' && !o.lowball && !o.nurAnlegen, muggins: o.zaehlen === 'muggins', strafe: o.zuviel === 'strafe', auktion: o.auktion && !o.lowball && !o.nurAnlegen,
      };
      const cards = kit.shuffle(kit.buildDeck({ ...ctx.manifest.deck, jokers: o.joker }), ctx.rng); const hands = side.map(() => []); const first = (ctx.dealer + 1) % n;
      for (let i = 0; i < n * plan.n; i++) hands[(first + i) % n].push(cards.pop());
      const extra = n === 3 ? [cards.pop()] : []; const from = ctx.carry?.stand; const totals = ctx.totals || zero(); const stand = Array.from({ length: count_ }, (_, i) => (from ? from[i] : Math.abs(totals[i])));
      const state = {
        phase: rules.auktion ? 'bieten' : 'ablegen', rules, plan, side, dealer: ctx.dealer, krippe: ctx.dealer, goal: ctx.goal || 0, brett: o.ziel, turn: rules.auktion ? first : null,
        hands: hands.map(sorted), blatt: side.map(() => []), zweit: side.map(() => []), gelegt: side.map(() => []), wahl: side.map(() => []), schritt: zero(), fertig: side.map(() => false), extra, crib: [], stock: cards, starter: null,
        gebot: { hoch: 0, seat: null, aus: side.map(() => false) }, reihe: [], alt: [], count: 0, letzter: null, go: side.map(() => false), min: zero(), z: null,
        stand, zurueck: ctx.carry?.zurueck?.slice() || stand.map((n) => (from ? Math.max(0, n - 6) : n)), start: stand.slice(), konto: side.map(() => ({ anlegen: 0, hand: 0, krippe: 0, extra: 0 })), best: zero(), am: null, siege: ctx.carry?.siege || Array(count_).fill(0), pay: ctx.carry?.pay || zero(),
      };
      ctx.emit({ type: 'deal' });
      if (ctx.carry?.gleich) {                                       // nur für Übungen: Die zuletzt gegebenen Karten liegen schon in der Krippe
        hands.forEach((h, i) => { state.gelegt[i] = h.slice(plan.n - plan.weg); state.blatt[i] = sorted(h.slice(0, plan.n - plan.weg)); state.hands[i] = state.blatt[i].slice(); state.fertig[i] = true; });
        state.crib = [...state.gelegt.flat(), ...extra]; state.starter = cards.pop(); state.turn = first; if (ctx.carry.gleich === 'zaehlen') startCount(state, ctx); else state.phase = 'anlegen'; return state;
      }
      if (n === 2 && o.karten === 5 && o.drei && !from && totals.every((x) => !x)) peg(state, first, 3, 'extra', ctx, { de: 'Drei für den Nachteil', en: 'Three for last' });
      return state;
    },

    turn(state) {
      if (state.phase === 'ablegen') return seats(state).filter((i) => !state.fertig[i]);
      return state.phase === 'anlegen' && !fits(state, state.turn).length ? null : state.turn;
    },

    auto(state) {
      const { phase, z } = state;
      if (phase === 'starter') return { id: 'starter', delay: 900 };
      if (phase === 'anlegen' && !fits(state, state.turn).length) return { id: 'go', delay: 1000 };
      if (phase === 'raeumen') return { id: 'raeumen', delay: 1500 };
      if (phase !== 'zaehlen') return null;
      if (z.k < 0) return { id: `blatt:${z.i}`, delay: z.nur ? 1600 : 700 };                             // die Karten rücken erst in die Mitte
      const end = z.k >= z.steps.length - 1; const same = z.k > 0 && z.steps[z.k].art === z.steps[z.k - 1].art;
      return { id: 'zaehlen', delay: end ? (z.nur && z.said === z.sum ? 1700 : 1450) : same ? 700 : 1050 };
    },

    legal(state, seat) {
      const { phase } = state; if (!(seat >= 0)) return [];
      if (phase === 'ablegen') {
        if (state.fertig[seat] !== false) return []; const wahl = state.wahl[seat]; const need = toLay(state, seat);
        const list = state.hands[seat].filter((c) => wahl.length < need || wahl.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: wahl.includes(card) }));
        if (wahl.length === need) list.push({ id: 'legen', label: state.schritt[seat] ? { de: 'Als zweites Blatt weglegen', en: 'Set aside as second hand' } : { de: 'In die Krippe legen', en: 'Put into the crib' }, tone: 'gold' });
        return list;
      }
      if (seat !== state.turn) return [];
      if (phase === 'bieten') { const { hoch } = state.gebot; const list = [{ id: 'passen', label: { de: 'Passen', en: 'Pass' }, tone: 'muted' }]; for (let n = hoch + 1; n <= Math.min(12, hoch + 6); n++) list.push({ id: `biet:${n}`, label: { de: `${n} bieten`, en: `Bid ${n}` }, tone: 'gold', scale: 'biet', value: n, ...(n === hoch + 1 ? { start: true } : {}) }); return list; }
      if (phase === 'anlegen') {
        return fits(state, seat).flatMap((card) => (!joker(card) ? [{ id: `play:${card}`, card }] : Array.from({ length: 13 }, (_, r) => r).filter((r) => state.count + worth(r) <= 31).map((r) => ({ id: `play:${card}=${RANKS[r]}`, card, label: short(r), group: { de: 'Der Joker zählt als', en: 'The joker counts as' }, tone: 'paper' }))));
      }
      if (phase === 'ansagen') { const most = MOST[state.z.cards.length]; return Array.from({ length: most + 1 }, (_, n) => ({ id: `zahl:${n}`, label: pkt(n), tone: 'gold', scale: 'zahl', value: n, pace: 1.4, ...(n === 6 ? { start: true } : {}) })); }
      if (phase === 'muggins') { const { said, cards } = state.z; const list = [{ id: 'stimmt', label: { de: 'Stimmt', en: 'That is right' }, tone: 'muted', pace: 0.5 }]; for (let n = said + 1; n <= MOST[cards.length]; n++) list.push({ id: `mehr:${n}`, label: { de: `Muggins, es sind ${n}`, en: `Muggins, it is ${n}` }, tone: 'gold', scale: 'mehr', value: n, ...(n === said + 1 ? { start: true } : {}) }); return list; }
      return [];
    },

    /** Ohne Spielhilfe steht „Go“ immer da, auch wenn noch eine Karte passt. */
    tempting(state, seat) { return state.phase === 'anlegen' && seat === state.turn && state.count > 0 && fits(state, seat).length ? [{ id: 'go', label: { de: 'Go', en: 'Go' }, tone: 'muted', why: { de: 'Du hast noch eine Karte, die passt', en: 'You still have a card that fits' } }] : []; },
    /** Spielhilfe „Foul“: Ein falscher Zug beim Anlegen bringt jedem Gegner zwei Punkte. Sind Punkte schlecht, nimmt man sie selbst. */
    foul(state, seat, ctx) { if (state.phase === 'anlegen') for (const o of state.rules.lowball ? [seat] : rivals(state, seat)) if (peg(state, o, allowed(state, state.side[o], 2, true), 'extra', ctx, { de: 'Strafe', en: 'Penalty' })) return; },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');
      if (verb === 'biet' || verb === 'passen') {
        const g = state.gebot; if (verb === 'biet') { g.hoch = Number(arg); g.seat = seat; ctx.emit({ type: 'say', seat, sound: 'bid', text: String(g.hoch) }); } else { g.aus[seat] = true; ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Passe', en: 'Pass' } }); }
        const next = seats(state).map((k) => after(state, seat, k + 1)).find((s) => !g.aus[s] && s !== g.seat); if (next !== undefined) { state.turn = next; return; }
        state.turn = null; state.phase = 'ablegen'; if (g.seat == null) return; state.krippe = g.seat;
        for (const o of rivals(state, g.seat)) if (peg(state, o, allowed(state, state.side[o], g.hoch, false), 'extra', ctx, { de: 'Gebot', en: 'Bid' })) return; return;
      }
      if (verb === 'wahl') { const w = state.wahl[seat]; state.wahl[seat] = w.includes(arg) ? w.filter((c) => c !== arg) : [...w, arg]; return; }
      if (verb === 'legen') {
        const w = state.wahl[seat]; state.hands[seat] = state.hands[seat].filter((c) => !w.includes(c)); state.wahl[seat] = [];
        if (state.schritt[seat]) state.zweit[seat] = sorted(w); else state.gelegt[seat] = w;
        if (state.plan.zweit && !state.schritt[seat]) { state.schritt[seat] = 1; return; }
        state.fertig[seat] = true; state.blatt[seat] = state.hands[seat].slice(); ctx.emit({ type: 'sound', name: 'card' });
        if (state.fertig.every(Boolean)) { state.crib = [...state.gelegt.flat(), ...state.extra]; state.phase = 'starter'; } return;
      }
      if (verb === 'starter') {
        while (joker(state.stock[state.stock.length - 1])) state.stock.unshift(state.stock.pop());   // ein Joker wird nie Starter
        state.starter = state.stock.pop(); ctx.emit({ type: 'flip' });
        if (rank(state.starter) === 'J' && state.rules.heels && peg(state, state.dealer, allowed(state, state.side[state.dealer], 2, false), 'extra', ctx, { de: 'Bube als Starter', en: 'Jack as starter' }, 'announce')) return;
        state.phase = 'anlegen'; state.turn = after(state, state.dealer); return;
      }
      if (verb === 'play') { const [card, as] = arg.split('='); lay(state, seat, card, as ? RANKS.indexOf(as) : pos(card), ctx); return; }
      if (verb === 'go') { const s = state.turn; state.go[s] = true; state.min[s] = Math.max(state.min[s], 32 - state.count); ctx.emit({ type: 'say', seat: s, sound: 'pass', text: { de: 'Go!', en: 'Go!' } }); onward(state, s, ctx); return; }
      if (verb === 'raeumen') { sweep(state, ctx); return; }
      if (verb === 'zaehlen' || verb === 'blatt') { step(state, ctx); return; }
      const { z } = state;
      if (verb === 'zahl') { z.said = Number(arg); ctx.emit({ type: 'say', seat, text: pkt(z.said) }); z.queue = state.rules.muggins && z.said < MOST[z.cards.length] ? rivals(state, seat) : []; } else if (verb === 'mehr') { const n = Number(arg); if (n <= z.sum) { z.found = { seat, n: n - Math.min(z.said, z.sum) }; z.queue = []; } else { ctx.emit({ type: 'say', seat, sound: 'lie', text: { de: `${n}? Leider nein`, en: `${n}? No` } }); z.queue.shift(); } } else z.queue.shift();
      if (z.queue.length) { state.phase = 'muggins'; [state.turn] = z.queue; } else settle(state, ctx);
    },

    explain(state, seat, actionId) {
      const [verb, arg] = actionId.split(':'); const { rules } = state; const ours = mates(state, state.krippe, seat);
      if (verb === 'passen') return { de: 'mehr bringt die Krippe wohl nicht ein', en: 'the crib will hardly bring in more than that' }; if (verb === 'biet') return { de: 'zu deinem Blatt passt eine eigene Krippe', en: 'a crib of your own suits your hand' };
      if (verb === 'legen') return state.schritt[seat] ? { de: 'so sind beide Blätter zusammen am meisten wert', en: 'that makes both hands together worth the most' } : { de: 'so bleibt dir das beste Blatt', en: 'that leaves you the best hand' };
      if (verb === 'wahl') {
        if (state.wahl[seat].includes(arg)) return { de: 'die behältst du besser', en: 'you had better keep that one' }; if (state.schritt[seat]) return { de: 'die passt gut ins zweite Blatt', en: 'it fits well into the second hand' }; if (rules.lowball) return { de: 'sie würde dir Punkte einbringen', en: 'it would earn you points' };
        return ours ? { de: 'sie kann in der Krippe noch für dich punkten', en: 'it may still score for you in the crib' } : { de: 'deine übrigen Karten sind zusammen mehr wert', en: 'your other cards are worth more together' };
      }
      if (verb === 'zahl') return { de: 'das sind alle Kombinationen zusammen', en: 'that is every combination added up' }; if (verb === 'stimmt') return { de: 'es fehlt nichts', en: 'nothing is missing' }; if (verb === 'mehr') return { de: 'da wurde etwas übersehen', en: 'something was missed' };
      if (verb !== 'play') return null;
      const [card, as] = arg.split('='); const r = as ? RANKS.indexOf(as) : pos(card); const sum = state.count + worth(r); const g = pegging([...ranksOf(state), r], sum); const n = g.fifteen + g.full + g.pair + g.run;
      if (n) return rules.lowball ? { de: 'das kostet hier am wenigsten', en: 'it costs the least here' } : { de: `das bringt sofort ${pkt(n).de}`, en: `that scores ${pkt(n).en} at once` };
      if (!state.count) return worth(r) < 5 ? { de: 'darauf kann niemand sofort 15 machen', en: 'nobody can make 15 on it straight away' } : { de: 'das ist der sicherste Anfang', en: 'it is the safest lead' };
      if (sum > 21) return { de: `bei ${sum} müssen andere vielleicht „Go“ sagen`, en: `at ${sum} others may have to say “Go”` };
      if (sum < 15 && sum > 4) return { de: 'die übrigen Karten brauchst du später dringender', en: 'you will need your other cards more later' };
      return sum < 5 ? { de: 'damit bleibt der Zähler unter fünf', en: 'that keeps the count below five' } : { de: `auf ${sum} kann niemand mehr 15 machen`, en: `at ${sum} nobody can make 15 any more` };
    },

    view(state, seat) {
      const { phase, z, rules, side } = state; const counting = !!z && phase !== 'ende'; const open = !!z || (phase === 'ende' && !!state.starter); const now = counting ? z.list[z.i] : null; const own = phase === 'ansagen' && now.seat === seat; const gone = new Set(now ? z.cards : []); const at = phase === 'zaehlen' && z.k >= 0 && !(z.nur && z.said === z.sum) ? z.steps[z.k] : null; const lit = at && new Set(at.cards);
      const zones = state.hands.map((h, i) => { const cards = own && i === seat ? z.cards : open ? h.filter((c) => !gone.has(c)) : h; return { id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat || open ? cards.map((c) => show(c)) : hide(h.length, `h${i}-`) }; });
      const crib = kit.sum(state.gelegt, (g) => g.length) + state.extra.length; const label = state.krippe === seat ? { de: 'Deine Krippe', en: 'Your crib' } : { de: `Krippe: ${s_(state.krippe)}`, en: `Crib: ${s_(state.krippe)}` };
      const starter = { id: 'starter', kind: 'stack', line: now ? 2 : 1, label: state.starter ? { de: 'Starter', en: 'Starter' } : { de: 'Stapel', en: 'Stock' }, cards: state.starter ? [show(state.starter, lit && !lit.has(state.starter) ? { dim: true } : undefined)] : hide(1, 'stapel') };
      const taken = !!now && now.art === 'krippe'; const box = { id: 'krippe', kind: 'stack', line: now ? 2 : 1, keep: phase === 'ablegen', ...(taken || !(crib || phase === 'ablegen') ? {} : { label }), cards: taken || phase === 'ende' ? [] : hide(Math.min(crib, 2), 'krippe'), ...(crib && !taken ? { count: crib } : {}) };
      const second = seat >= 0 && state.zweit[seat].length && !(z && z.list.slice(0, z.i + 1).some((x) => x.seat === seat && x.art === 'zweit')) ? [{ id: 'zweit', kind: 'row', line: 1, step: 0.36, label: { de: 'Zweites Blatt', en: 'Second hand' }, cards: state.zweit[seat].map((c) => show(c)) }] : [];
      if (now) {
        const who = whose(state, z.i, seat); const n = z.nur && z.said === z.sum ? z.sum : z.shown; const m = z.cards.length;
        if (own) zones.push(box, starter); else zones.push(...(phase === 'muggins' ? [] : [box, ...second]), { id: 'zaehl', kind: 'row', line: 2, step: m > 4 ? 0.7 : 0.94, label: phase !== 'zaehlen' || (z.k < 0 && !z.nur) ? who : { de: `${who.de}: ${pkt(n).de}`, en: `${who.en}: ${pkt(n).en}` }, cards: z.cards.map((c) => show(c, { ...(now.art === 'krippe' ? { from: 'krippe' } : {}), ...(lit && !lit.has(c) ? { dim: true } : {}) })) }, starter);
      } else {
        zones.push(starter, box, ...second); if (state.alt.length && !open) zones.push({ id: 'alt', kind: 'row', line: 1, step: 0.3, label: { de: 'Schon gespielt', en: 'Already played' }, cards: state.alt.map((x) => show(x.card, { dim: true })) });
        if (state.reihe.length && !open) zones.push({ id: 'reihe', kind: 'row', line: 2, step: 0.62, room: 4, label: { de: `Zähler: ${state.count}`, en: `Count: ${state.count}` }, cards: state.reihe.map((x) => show(x.card, { by: x.seat, tone: TONE[side[x.seat]], mark: joker(x.card) ? { de: `${short(x.r).de}: ${x.sum}`, en: `${short(x.r).en}: ${x.sum}` } : String(x.sum) })) });
      }
      const mine = seat >= 0 && phase === 'anlegen' && state.turn === seat; const ok = mine ? fits(state, seat) : []; const why = {}; if (mine) for (const c of state.hands[seat]) if (!ok.includes(c)) { const n = state.count + value(c); why[c] = { de: `Damit wärst du bei ${n}, erlaubt sind höchstens 31`, en: `That would make ${n}, but 31 is the limit` }; }
      if (seat >= 0 && phase === 'ablegen' && !state.fertig[seat] && state.wahl[seat].length === toLay(state, seat)) for (const c of state.hands[seat]) if (!state.wahl[seat].includes(c)) why[c] = { de: 'Du hast schon genug gewählt. Tipp erst eine davon wieder an', en: 'You have already chosen enough. Tap one of them again first' };
      const goal = state.goal || state.brett; const l = lines_(goal); const me = seat >= 0 ? side[seat] : -1;
      const pegs = state.stand.map((n, i) => ({ seat: i, at: Math.min(n, goal), back: Math.min(state.zurueck[i], goal), tone: TONE[i], ...(side.length === 4 && me >= 0 ? { label: i === me ? { de: 'Ihr', en: 'You two' } : { de: 'Gegner', en: 'Opponents' } } : {}) }));
      const facts = []; if (rules.satz > 1) facts.push({ label: { de: 'Gewonnene Spiele', en: 'Games won' }, value: { de: score(state, state.siege, 'de'), en: score(state, state.siege, 'en') } }); if (rules.auktion && phase === 'bieten' && state.gebot.seat != null) facts.push({ label: { de: 'Höchstes Gebot', en: 'Highest bid' }, value: String(state.gebot.hoch) });
      return {
        phase: phase === 'anlegen' || phase === 'raeumen' ? 'play' : phase, prompt: prompt(state, seat), tip: tip(state, seat), dealer: state.dealer,
        seats: state.hands.map((h, i) => ({ cards: h.length, points: state.stand[side[i]], badges: i === seat ? [] : [{ text: String(state.stand[side[i]]), tone: TONE[side[i]] }, ...(phase === 'ablegen' && !state.fertig[i] ? [{ text: { de: 'wählt aus', en: 'choosing' }, tone: 'muted' }] : []), ...(phase === 'anlegen' && state.go[i] ? [{ text: { de: 'Go', en: 'Go' }, tone: 'gold' }] : []), ...(state.krippe === i && state.krippe !== state.dealer ? [{ text: { de: 'Krippe', en: 'Crib' }, tone: 'gold' }] : [])] })),
        zones, facts, track: { goal, pegs, ...(rules.skunk !== 'aus' ? { marks: [{ at: l.skunk, text: { de: 'Skunk-Linie', en: 'Skunk line' } }, ...(l.double && rules.skunk !== 'einfach' ? [{ at: l.double, text: { de: 'Double-Skunk-Linie', en: 'Double skunk line' } }] : [])] } : {}) },
        ...(Object.keys(why).length ? { why } : {}), ...(phase === 'zaehlen' && !z.nur ? { idle: 'turn' } : {}),
      };
    },

    result,

    /** Fremde Hände, Krippe und Stapel neu mischen. Wer „Go“ gesagt hat, hatte nichts Kleines mehr. */
    determinize(state, seat, rng) {
      const x = clone(state); if (state.phase === 'ende') return x; const others = seats(state).filter((i) => i !== seat); const counted = (i, art) => !!state.z && state.z.list.slice(0, state.z.i + 1).some((e) => e.art === art && (art === 'krippe' || e.seat === i));
      const cribKnown = counted(0, 'krippe'); const pool = state.stock.slice(); const shut = !state.z; if (!cribKnown) pool.push(...state.extra);
      for (const i of others) { if (shut) pool.push(...state.hands[i]); if (!cribKnown) pool.push(...state.gelegt[i]); if (!counted(i, 'zweit')) pool.push(...state.zweit[i]); }
      let cards = kit.shuffle(pool, rng); const take = (n, may) => { const out = []; if (!may) return cards.splice(0, n); cards = cards.filter((c) => (out.length < n && may(c) ? (out.push(c), false) : true)); return out; };
      if (shut) {
        // Wer am Zug ist, kann entweder legen oder nicht: Beides sieht man ihm an, bevor er etwas tut
        const who = state.phase === 'anlegen' && state.turn !== seat ? state.turn : -1; const stuck = who >= 0 && !fits(state, who).length; const least = (i) => Math.max(state.min[i], i === who && stuck ? 32 - state.count : 0); const all = cards;
        const over = (low) => (low ? (c) => !joker(c) && value(c) >= low : () => true); const order = others.slice().sort((a, b) => least(b) - least(a)); let got;
        for (let k = 0; k < 6; k++) {
          cards = k < 5 ? kit.shuffle(all, rng) : all.slice().sort((a, b) => value(a) - value(b)); got = {}; const first = who >= 0 && !stuck ? take(1, (c) => over(least(who))(c) && state.count + value(c) <= 31) : [];
          for (const i of order) { const own = i === who ? first : []; got[i] = [...own, ...take(state.hands[i].length - own.length, over(least(i)))]; } if (order.every((i) => got[i].length === state.hands[i].length)) break;
        }
        for (const i of others) { const old = new Set(state.hands[i]); x.hands[i] = sorted(got[i]); if (state.blatt[i].length) x.blatt[i] = [...state.blatt[i].filter((c) => !old.has(c)), ...x.hands[i]]; }
      }
      for (const i of others) { x.wahl[i] = []; if (!cribKnown) x.gelegt[i] = take(state.gelegt[i].length); if (!counted(i, 'zweit')) x.zweit[i] = sorted(take(state.zweit[i].length)); }
      if (!cribKnown) { x.extra = take(state.extra.length); if (state.crib.length) x.crib = [...x.gelegt.flat(), ...x.extra]; }
      x.stock = cards; return x;
    },
  };
};
