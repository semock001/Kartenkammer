/*
 * Euchre. Fünf Karten, eine Seite bestimmt den Trumpf und muss mindestens drei der fünf Stiche holen.
 * Höchster Trumpf ist der Trumpf-Bube (rechter Bube), danach der andere Bube derselben Farbgruppe (linker Bube). Er gehört ganz zum Trumpf.
 *
 * state.phase:  tausch  → drei Neunen oder Zehnen gegen verdeckte Karten tauschen (Hausregel)
 *               nehmen  → reihum: Soll die Farbe der offenen Karte Trumpf sein? Dann nimmt der Geber sie auf
 *               farbe   → zweite Runde: eine andere Farbe nennen, der Schalter „allein“ steht in state.will
 *               ablegen → der Geber legt eine Karte weg
 *               beste   → beim Alleingang gibt der Partner seine beste Karte ab (Hausregel), dann legt der Spieler eine weg
 *               gegen   → ein Gegner darf allein dagegenhalten (Hausregel)
 *               spiel, stich, ende
 * state.mode: Trumpffarbe, 'N' ohne Trumpf, 'L' ohne Trumpf und umgekehrt (die Neun ist die höchste). state.aus: Wer aussetzt, weil ein Partner allein spielt.
 */
export default (kit) => {
  const { show, hide } = kit;
  const RANKS = '789TJQKA'; const RING = 'DCHS'; const TWIN = { C: 'S', S: 'C', H: 'D', D: 'H' }; const X = 'X';
  const SUIT = { C: { de: 'Kreuz', en: 'clubs' }, S: { de: 'Pik', en: 'spades' }, H: { de: 'Herz', en: 'hearts' }, D: { de: 'Karo', en: 'diamonds' }, X: { de: 'Benny', en: 'the benny' } };
  const both = (a, b) => ({ de: a, en: b }); const s = (i) => `{s${i}}`; const stiche = (n) => both(`${n} ${n === 1 ? 'Stich' : 'Stiche'}`, `${n} ${n === 1 ? 'trick' : 'tricks'}`); const punkte = (n) => both(`${n} ${n === 1 ? 'Punkt' : 'Punkte'}`, `${n} ${n === 1 ? 'point' : 'points'}`);
  const isBenny = (c) => c[0] === X || c === 'S2.0'; const farbig = (mode) => !!mode && mode !== 'N' && mode !== 'L';
  /** Zu welcher Farbe zählt die Karte bei diesem Trumpf? Der Benny gehört zum Trumpf, ohne Trumpf ist er eine Gruppe für sich. */
  const group = (mode, c) => (isBenny(c) ? (farbig(mode) ? mode : X) : farbig(mode) && c[1] === 'J' && c[0] === TWIN[mode] ? mode : c[0]);
  const height = (mode, c) => (isBenny(c) ? 10 : farbig(mode) && c[1] === 'J' && c[0] === mode ? 9 : farbig(mode) && c[1] === 'J' && c[0] === TWIN[mode] ? 8 : mode === 'L' ? 7 - RANKS.indexOf(c[1]) : RANKS.indexOf(c[1]));
  const isTrump = (mode, g) => g === X || g === mode;
  const beats = (mode, a, b) => { const g = group(mode, a); const q = group(mode, b); return g === q ? height(mode, a) > height(mode, b) : isTrump(mode, g) && !isTrump(mode, q); };
  const sorted = (mode, hand) => { const at = RING.indexOf(farbig(mode) ? mode : 'S'); const place = (c) => { const g = group(mode, c); return g === X ? 9 : (RING.indexOf(g) - at + 7) % 4; }; return hand.slice().sort((a, b) => place(a) - place(b) || height(mode, a) - height(mode, b)); };

  /* ------------------------------------------------------------ Seiten */
  const size = (state) => state.hands.length;
  const mates = (state, seat) => state.team.map((t, i) => (t === state.team[seat] && i !== seat ? i : -1)).filter((i) => i >= 0);
  const names = (state, side, and = ', ') => state.team.map((t, i) => (t === side ? s(i) : null)).filter(Boolean).join(and);
  const order = (state) => state.hands.map((_, k) => (state.dealer + 1 + k) % size(state));
  const next = (state, seat) => { let i = seat; do i = (i + 1) % size(state); while (state.aus.includes(i)); return i; };
  const sideTricks = (state, side) => kit.sum(state.tricks, () => 0) + state.tricks.reduce((a, t, i) => a + (state.team[i] === side ? t : 0), 0);
  const sideCount = (state) => Math.max(...state.team) + 1;
  const sumOf = (state, side) => state.sum[state.team.indexOf(side)];

  /* ------------------------------------------------------------ Karten */
  function pack(rules, n) {
    const least = n === 6 ? 32 : rules.blatt; const ranks = [...RANKS].slice(least === 24 ? 2 : least === 28 ? 1 : 0); const cards = kit.buildDeck({ ranks }); if (rules.benny !== 'nein') cards.push(rules.benny === 'zwei' ? 'S2.0' : 'X1.0'); return cards;
  }
  function deal(state, ctx) {
    const n = size(state); const cards = kit.shuffle(pack(state.rules, n), ctx.rng); const empty = () => state.hands.map(() => []);
    Object.assign(state, { hands: empty(), trick: [], last: null, count: 0, tricks: state.hands.map(() => 0), played: empty(), lim: state.hands.map(() => ({})), known: state.hands.map(() => ({})), genommen: null, neu: empty(), mode: null, maker: null, allein: false, will: false, gegen: null, aus: [], said: state.hands.map(() => null), los: false });
    cards.slice(0, 5 * n).forEach((c, i) => state.hands[(state.dealer + 1 + i) % n].push(c)); state.hands = state.hands.map((h) => sorted(null, h)); [state.up] = cards.slice(5 * n); state.kitty = cards.slice(5 * n + 1).map((card) => ({ card, by: null }));
    // Liegt der Benny oben, nennt der Geber ungesehen eine Farbe. Das ist nichts anderes als ein Los.
    state.farbe = isBenny(state.up) ? 'CSHD'[ctx.rng.int(4)] : state.up[0]; state.los = isBenny(state.up);
    ctx.emit({ type: 'deal' }); ctx.emit({ type: 'flip' }); if (state.los) ctx.emit({ type: 'say', seat: state.dealer, sound: 'announce', text: both(`${SUIT[state.farbe].de}!`, `${kit.SUIT_NAMES[state.farbe].en}!`) });
    stage(state, ctx, 0);
  }
  /** Darf der Sitz drei Neunen oder drei Zehnen gegen verdeckte Karten tauschen? */
  const lows = (state, seat) => (state.kitty.length >= 3 && state.kitty.every((x) => x.by === null) ? ['9', 'T'].filter((r) => state.hands[seat].filter((c) => c[1] === r).length >= 3) : []);
  /** Blätter, mit denen man nach der Hausregel neu geben lassen darf. */
  function poor(state, seat) { const how = state.rules.neugeben; const hand = state.hands[seat]; if (how === 'nein' || hand.some(isBenny)) return false; const small = hand.every((c) => '789T'.includes(c[1])); return how === 'bauer' ? small : small || (hand.every((c) => '789TA'.includes(c[1])) && !hand.some((c) => c[0] === state.farbe)); }

  /* ------------------------------------------------------------ Ablauf */
  const STAGES = ['tausch', 'nehmen', 'farbe'];
  function stage(state, ctx, k) {
    for (; k < 3; k++) { state.stage = k; state.phase = STAGES[k]; state.queue = order(state).filter((i) => k > 0 || (state.rules.unten && lows(state, i).length) || poor(state, i)); if (state.queue.length) { state.turn = state.queue[0]; if (k === 2) state.said = state.said.map(() => null); return; } }
    // Alle haben gepasst: Es wird neu gegeben, der Nächste ist Geber
    state.dealer = (state.dealer + 1) % size(state); ctx.emit({ type: 'bonus', seat: state.dealer, sound: 'swap', text: both('Alle passen, neu geben', 'Everyone passed, new deal') }); deal(state, ctx);
  }
  function pass(state, ctx) { state.will = false; state.queue.shift(); if (state.queue.length) state.turn = state.queue[0]; else stage(state, ctx, state.stage + 1); }

  /** Welche Trümpfe darf der Sitz in der zweiten Runde nennen? */
  function choices(state, seat) {
    const own = (g) => !state.rules.besitz || state.hands[seat].some((c) => c[0] === g || isBenny(c)); const list = [...'CSHD'].filter((g) => g !== state.farbe); const may = list.filter(own); const must = state.rules.alle === 'geber' && state.queue.length === 1 && state.phase === 'farbe';
    return [...(may.length || !must ? may : list), ...(state.rules.ohne === 'nein' ? [] : state.rules.ohne === 'hoch' ? ['N'] : ['N', 'L'])];
  }
  const canTake = (state, seat) => !state.rules.besitz || state.hands[seat].some((c) => c[0] === state.farbe || isBenny(c));
  const teamed = (state) => state.team.some((t, i) => state.team.indexOf(t) !== i);
  /** Kanadisch: Wer seinem Partner den Trumpf verschafft, muss allein spielen. */
  const forcedAlone = (state, seat) => state.rules.partnerallein && seat !== state.dealer && mates(state, seat).includes(state.dealer);

  function make(state, ctx, seat, mode, alone) {
    state.maker = seat; state.mode = mode; state.allein = alone; state.aus = alone ? mates(state, seat) : []; state.said = state.said.map((x, i) => (i === seat ? 'spielt' : x)); const pick = state.phase === 'nehmen';
    const word = mode === 'N' ? both('Ohne Trumpf', 'No trumps') : mode === 'L' ? both('Ohne Trumpf, die Kleinen hoch', 'No trumps, low cards high') : pick ? (seat === state.dealer ? both('Ich nehme sie', 'I pick it up') : both('Nimm sie!', 'Pick it up!')) : both(SUIT[mode].de, kit.SUIT_NAMES[mode].en);
    ctx.emit({ type: 'say', seat, sound: 'announce', text: alone ? both(`${word.de.replace('!', '')}, allein!`, `${word.en.replace('!', '')}, alone!`) : word });
    state.hands = state.hands.map((h) => sorted(mode, h));
    if (pick && !state.aus.includes(state.dealer)) { const d = state.dealer; state.hands[d] = sorted(mode, [...state.hands[d], state.up]); state.neu[d] = [state.up]; state.genommen = state.up; state.up = null; state.phase = 'ablegen'; state.turn = d; state.queue = []; return; }
    best(state, ctx);
  }
  /** Nach dem Trumpf: beste Karte des Partners, dann allein dagegen, dann geht es los. */
  function best(state, ctx) {
    if (state.rules.beste && state.allein) { const [p] = state.aus; state.phase = 'beste'; state.turn = p; state.queue = [p]; return; }
    counter(state, ctx);
  }
  function counter(state, ctx) { if (state.rules.gegenallein && teamed(state)) { state.phase = 'gegen'; state.queue = order(state).filter((i) => state.team[i] !== state.team[state.maker]); [state.turn] = state.queue; return; } begin(state, ctx); }
  function begin(state, ctx) {
    state.phase = 'spiel'; state.queue = []; state.neu = state.neu.map(() => []); state.turn = next(state, state.allein && state.rules.aufspiel === 'gegner' ? state.maker : state.dealer); ctx.emit({ type: 'sound', name: 'done' });
  }

  function winner(state) { const { trick, mode } = state; let b = trick[0]; for (const t of trick) if (beats(mode, t.card, b.card)) b = t; return b; }
  function playable(state, seat) { const hand = state.hands[seat]; if (!state.trick.length) return hand; const led = group(state.mode, state.trick[0].card); const same = hand.filter((c) => group(state.mode, c) === led); return same.length ? same : hand; }
  function put(state, seat, card, ctx) {
    const { trick, mode } = state; if (trick.length) { const led = group(mode, trick[0].card); if (group(mode, card) !== led) state.lim[seat][led] = true; }
    state.hands[seat] = state.hands[seat].filter((c) => c !== card); delete state.known[seat][card]; if (state.genommen === card) state.genommen = null; trick.push({ seat, card }); state.played[seat].push(card);
    if (farbig(mode) && height(mode, card) >= 8 && group(mode, card) === mode) ctx.emit({ type: 'bonus', seat, sound: 'announce', text: isBenny(card) ? both('Der Benny!', 'The benny!') : height(mode, card) === 9 ? both('Rechter Bube', 'Right bower') : both('Linker Bube', 'Left bower') });
    if (trick.length === size(state) - state.aus.length) { state.phase = 'stich'; state.turn = null; } else state.turn = next(state, seat);
  }
  function collect(state, ctx) {
    const w = winner(state).seat; state.tricks[w] += 1; state.count += 1; state.last = { winner: w, cards: state.trick }; state.trick = []; state.turn = w; state.phase = 'spiel'; ctx.emit({ type: 'trick', seat: w });
    const mine = state.team[w] === state.team[state.maker]; const t = sideTricks(state, state.team[state.maker]); if (mine && t === 3) ctx.emit({ type: 'bonus', seat: w, sound: 'done', text: both('Drei Stiche geschafft', 'Three tricks made') }); else if (!mine && state.count - t === 3) ctx.emit({ type: 'bonus', seat: w, sound: 'bust', text: both('Aufgelaufen!', 'Euchred!') });
    if (state.count === 5) { state.phase = 'ende'; state.turn = null; }
  }

  /* -------------------------------------------------------- Abrechnung */
  function score(state) {
    const n = sideCount(state); const m = state.team[state.maker]; const pts = Array(n).fill(0); const got = sideTricks(state, m); const lines = []; const { rules } = state; const foul = state.foul != null ? state.team[state.foul] : -1; const solo = !teamed(state); const who = names(state, m); const add = (side, v, de, en) => { pts[side] += v; lines.push({ label: both(de, en), value: v > 0 ? `+${v}` : String(v).replace('-', '−') }); };
    const lost = foul >= 0 ? foul === m : got < 3; const all = got === 5; const alone = state.allein;
    if (foul >= 0 && foul !== m) { add(m, 2, `${who}: Foul der Gegner`, `${who}: foul by the opponents`); return { pts, lines, got, lost: false, foul }; }
    if (!lost) { const v = all ? (alone ? rules.alleinwert : solo && n === 3 ? 3 : 2) : 1; add(m, v, `${who}: ${stiche(got).de}${alone ? ' allein' : ''}`, `${who}: ${stiche(got).en}${alone ? ' alone' : ''}`); return { pts, lines, got, lost, foul }; }
    const zero = got === 0 && rules.super && foul < 0; const v = state.gegen !== null ? 4 : zero ? 4 : 2;
    const why = foul >= 0 ? both('Foul', 'foul') : both(`nur ${stiche(got).de}, aufgelaufen`, `only ${stiche(got).en}, euchred`);
    if (solo && n === 3 && rules.dritt === 'minus') { add(m, -v, `${who}: ${why.de}`, `${who}: ${why.en}`); return { pts, lines, got, lost, foul }; }
    lines.push({ label: both(`${who}: ${why.de}`, `${who}: ${why.en}`), value: '0' }); for (let t = 0; t < n; t++) if (t !== m) add(t, v, `${names(state, t)}: ${state.gegen !== null ? 'allein dagegengehalten' : zero ? 'alle Stiche abgewehrt' : 'abgewehrt'}`, `${names(state, t)}: ${state.gegen !== null ? 'defended alone' : zero ? 'defended every trick' : 'defended'}`);
    return { pts, lines, got, lost, foul };
  }

  /* ------------------------------------------------------------- Texte */
  const modeName = (mode) => (mode === 'N' ? both('ohne Trumpf', 'no trumps') : mode === 'L' ? both('ohne Trumpf, klein ist hoch', 'no trumps, low is high') : both(kit.SUIT_NAMES[mode].de, kit.SUIT_NAMES[mode].en));
  function prompt(state, seat) {
    const { phase, turn, trick, mode, farbe } = state; const name = SUIT[farbe]; const mine = turn === seat;
    if (phase === 'ende') return both('Runde beendet', 'Round over'); if (phase === 'stich') { const w = winner(state).seat; return w === seat ? both('Der Stich geht an dich', 'You take the trick') : both(`Der Stich geht an ${s(w)}`, `${s(w)} takes the trick`); }
    if (phase === 'tausch') return mine ? both('Dein Blatt ist schwach: Willst du etwas ändern?', 'Your hand is weak: do you want to change it?') : both(`${s(turn)} überlegt`, `${s(turn)} is thinking`);
    if (phase === 'nehmen') return mine ? (seat === state.dealer ? both(`Nimmst du die Karte und machst ${name.de} zum Trumpf?`, `Will you pick it up and make ${name.en} trumps?`) : both(`Soll ${name.de} Trumpf sein?`, `Should ${name.en} be trumps?`)) : both(`${s(turn)} überlegt`, `${s(turn)} is thinking`);
    if (phase === 'farbe') return mine ? both('Nennst du eine andere Farbe?', 'Will you name another suit?') : both(`${s(turn)} überlegt`, `${s(turn)} is thinking`);
    if (phase === 'ablegen') return mine ? both('Leg eine Karte weg', 'Put one card aside') : both(`${s(turn)} legt eine Karte weg`, `${s(turn)} puts a card aside`);
    if (phase === 'beste') return mine ? (seat === state.maker ? both('Leg eine Karte weg', 'Put one card aside') : both(`Gib ${s(state.maker)} deine beste Karte`, `Give ${s(state.maker)} your best card`)) : both(`${s(turn)} sucht eine Karte aus`, `${s(turn)} is choosing a card`);
    if (phase === 'gegen') return mine ? both('Willst du allein dagegenhalten?', 'Do you want to defend alone?') : both(`${s(turn)} überlegt`, `${s(turn)} is thinking`);
    if (state.aus.includes(seat)) return both('Du setzt aus, dein Partner spielt allein', 'You sit out while your partner plays alone'); if (!mine) return both(`${s(turn)} ist dran`, `${s(turn)} to play`); if (!trick.length) return both('Du spielst aus', 'You lead');
    const led = group(mode, trick[0].card); if (state.hands[seat].some((c) => group(mode, c) === led)) return led === X ? both('Du bist dran', 'Your turn') : both(`Du bist dran: ${SUIT[led].de} bedienen`, `Your turn: follow ${SUIT[led].en}`);
    return farbig(mode) && led !== mode && state.hands[seat].some((c) => group(mode, c) === mode) ? both(`Kein ${SUIT[led].de}: Stich mit Trumpf oder wirf ab`, `No ${SUIT[led].en}: trump it or throw off`) : both('Du kannst nicht bedienen: Wirf eine Karte ab', 'You cannot follow suit: throw off a card');
  }
  function tip(state, seat) {
    const { phase, turn, trick, mode, farbe } = state; if (seat < 0 || turn !== seat) return null; const hand = state.hands[seat]; const pal = mates(state, seat); const duo = pal.length > 0; const mineDeal = pal.includes(state.dealer);
    if (phase === 'tausch') return lows(state, seat).length && state.rules.unten ? both('Drei Neunen oder Zehnen darfst du gegen drei verdeckte Karten tauschen.', 'You may swap three nines or tens for three face-down cards.') : both('Mit so einem Blatt darfst du neu geben lassen.', 'With a hand like this you may ask for a new deal.');
    if (phase === 'nehmen') { const twin = SUIT[TWIN[farbe]].de; const base = both(`Zähl deine Trümpfe. Auch der ${twin}-Bube wäre einer.`, `Count your trumps. The jack of ${SUIT[TWIN[farbe]].en} would be one too.`); return seat === state.dealer ? both(`${base.de} Mit drei Trümpfen lohnt es sich meistens.`, `${base.en} With three trumps it is usually worth it.`) : mineDeal ? both(`${base.de} Die offene Karte bekommt dein Partner.`, `${base.en} Your partner gets the card.`) : both(`${base.de} Aber die offene Karte bekommt ein Gegner.`, `${base.en} But an opponent gets the card.`); }
    if (phase === 'farbe') return state.rules.alle === 'geber' && seat === state.dealer ? both('Alle haben gepasst. Als Geber musst du eine Farbe nennen, nimm deine beste.', 'Everyone has passed. As the dealer you must name a suit, so take your best.') : both(`${SUIT[farbe].de} geht nicht mehr. Nenn eine Farbe nur, wenn du drei Stiche erwartest${duo ? ', den Partner mitgerechnet' : ''}.`, `${kit.SUIT_NAMES[farbe].en} are out. Only name a suit if you expect three tricks${duo ? ', counting your partner' : ''}.`);
    if (phase === 'ablegen') return both('Am besten die einzige Karte einer Farbe, dann kannst du dort bald stechen. Trümpfe und Asse behältst du.', 'Best is a lone card of its suit, because then you can soon trump there. Keep trumps and aces.'); if (phase === 'beste') return seat === state.maker ? both('Wirf die schwächste Karte weg.', 'Put aside your weakest card.') : both('Der höchste Trumpf hilft am meisten, sonst ein Ass.', 'Your highest trump helps most, otherwise an ace.');
    if (phase === 'gegen') return both('Nur mit einem sehr starken Blatt: Dein Partner setzt dann aus. Hältst du den Spieler unter drei Stichen, gibt es vier Punkte.', 'Only with a very strong hand: your partner then sits out. Keep the maker below three tricks and you score four.');
    if (phase !== 'spiel') return null; const side = state.team[state.maker]; const ours = state.team[seat] === side; const t = sideTricks(state, side); const left = 5 - state.count;
    if (!trick.length) return ours ? (farbig(mode) && hand.some((c) => group(mode, c) === mode) ? both('Als Spieler ziehst du mit hohen Trümpfen den Gegnern ihre weg.', 'As the maker you lead high trumps to pull theirs.') : both('Hohe Karten gewinnen, solange die anderen noch bedienen müssen.', 'High cards win while the others still have to follow.')) : both('Gegen den Spieler sind Asse am besten, solange noch niemand stechen kann.', 'Against the maker aces work best while nobody can trump them yet.');
    const best = winner(state); if (pal.includes(best.seat)) return both('Der Stich gehört gerade deinem Partner. Wirf etwas Kleines dazu.', 'Your partner is winning this trick. Play something low.');
    if (ours) return t < 3 ? both(`${duo && !state.allein ? 'Euch' : 'Dir'} ${3 - t === 1 ? 'fehlt noch ein Stich' : `fehlen noch ${3 - t} Stiche`}.`, `You need ${3 - t === 1 ? 'one more trick' : `${3 - t} more tricks`}.`) : both('Geschafft sind drei Stiche. Alle fünf bringen noch mehr.', 'Three tricks are made. All five are worth even more.');
    const need = 3 - (state.count - t); return need > 0 && need <= left ? both(`Noch ${stiche(need).de}, dann ist der Spieler aufgelaufen.`, `${need === 1 ? 'One more trick' : `${need} more tricks`} and the maker is euchred.`) : both('Verhindert wenigstens, dass der Spieler alle fünf Stiche holt.', 'At least keep the maker from taking all five tricks.');
  }
  function why(state, seat, ok) {
    const out = {}; const { mode, trick } = state; const led = trick.length ? group(mode, trick[0].card) : null;
    for (const c of state.hands[seat]) if (!ok.includes(c)) out[c] = farbig(mode) && c[0] === led && group(mode, c) === mode ? both('Der linke Bube zählt als Trumpf', 'The left bower counts as a trump') : both(`Du musst ${SUIT[led].de} bedienen`, `You must follow ${SUIT[led].en}`); return out;
  }

  return {
    /* Für ai.js und Tests */
    group, height, isBenny, playable, sorted, score, mates, next, choices, pack, order,

    setup(ctx) {
      const n = ctx.players; const o = ctx.options; const team = ctx.teams ? ctx.teams.slice() : Array.from({ length: n }, (_, i) => i);
      const rules = { blatt: o.blatt, benny: o.benny, unten: o.unten, neugeben: o.neugeben, alle: o.alle, ohne: o.ohne, besitz: o.besitz, partnerallein: o.partnerallein, gegenallein: o.gegenallein, beste: o.beste, aufspiel: o.aufspiel, alleinwert: o.alleinwert, super: o.super, dritt: o.dritt };
      const state = { phase: 'start', dealer: ctx.dealer, team, rules, hands: Array.from({ length: n }, () => []), sum: (ctx.totals || team.map(() => 0)).slice(), goal: ctx.goal || 0, queue: [], turn: null }; deal(state, ctx); return state;
    },

    turn(state) { return state.phase === 'ende' || this.auto(state) ? null : state.turn; },
    auto(state) {
      const { phase, turn } = state; if (phase === 'stich') return { id: 'stich', delay: 1000 };
      if ((phase === 'nehmen' && !canTake(state, turn)) || (phase === 'farbe' && !choices(state, turn).length)) return { id: 'passen', delay: 700 };   // ohne eine Karte der Farbe bleibt nur Passen
      return null;
    },

    legal(state, seat) {
      const { phase, farbe, rules } = state; if (seat !== state.turn || phase === 'stich' || phase === 'ende') return []; const team = teamed(state);
      if (phase === 'spiel') return playable(state, seat).map((card) => ({ id: `play:${card}`, card }));
      if (phase === 'ablegen') return state.hands[seat].map((card) => ({ id: `leg:${card}`, card })); if (phase === 'beste') return state.hands[seat].map((card) => ({ id: `${seat === state.maker ? 'leg' : 'gib'}:${card}`, card }));
      if (phase === 'tausch') return [{ id: 'behalten', label: both('So spielen', 'Play it as it is'), tone: 'muted', pace: 0.4 }, ...(rules.unten ? lows(state, seat).map((r) => ({ id: `unten:${r}`, label: r === '9' ? both('Drei Neunen tauschen', 'Swap three nines') : both('Drei Zehnen tauschen', 'Swap three tens'), tone: 'gold' })) : []), ...(poor(state, seat) ? [{ id: 'neu', label: both('Neu geben lassen', 'Ask for a new deal'), tone: 'blue' }] : [])];
      if (phase === 'gegen') return [{ id: 'weiter', label: both('Mit Partner', 'With my partner'), tone: 'muted', pace: 0.4 }, { id: 'gegen', label: both('Allein dagegen', 'Defend alone'), tone: 'red' }];
      if (phase === 'nehmen') {
        const list = [{ id: 'passen', label: both('Passen', 'Pass'), tone: 'muted' }]; if (!canTake(state, seat)) return list; const alone = forcedAlone(state, seat);
        const word = seat === state.dealer ? both('Aufnehmen', 'Pick it up') : both(`${SUIT[farbe].de} als Trumpf`, `Make ${SUIT[farbe].en} trumps`); if (!alone) list.push({ id: 'nehmen', label: word, tone: 'gold' }); if (team) list.push({ id: 'nehmen:allein', label: alone ? both(`${word.de}, allein`, `${word.en}, alone`) : both('Und allein spielen', 'And play alone'), tone: 'red' }); return list;
      }
      const list = rules.alle === 'geber' && state.queue.length === 1 ? [] : [{ id: 'passen', label: both('Passen', 'Pass'), tone: 'muted' }]; const all = choices(state, seat); const label = (m) => (m === 'N' ? both('Ohne Trumpf', 'No trumps') : m === 'L' ? both('Ohne, klein ist hoch', 'None, low is high') : kit.SUIT_NAMES[m]); const icon = (m) => (farbig(m) ? { icon: m } : { tone: 'paper' });
      if (team) list.push({ id: 'allein', label: both('Allein spielen', 'Play alone'), tone: 'red', selected: state.will }); for (const m of all) list.push({ id: `farbe:${m}`, label: label(m), ...icon(m), group: both('Trumpf nennen', 'Name trumps') }); return list;
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':');
      if (verb === 'play') put(state, seat, arg, ctx); else if (verb === 'stich') collect(state, ctx);
      else if (verb === 'passen') { const i = state.turn; state.said[i] = 'passt'; ctx.emit({ type: 'say', seat: i, sound: 'pass', text: both('Ich passe', 'Pass') }); pass(state, ctx); } else if (verb === 'nehmen') make(state, ctx, seat, state.farbe, arg === 'allein'); else if (verb === 'allein') state.will = !state.will; else if (verb === 'farbe') make(state, ctx, seat, arg, state.will);
      else if (verb === 'leg') {
        state.hands[seat] = state.hands[seat].filter((c) => c !== arg); state.kitty.push({ card: arg, by: seat }); delete state.known[seat][arg]; state.neu[seat] = [];
        if (state.phase === 'ablegen') best(state, ctx); else counter(state, ctx);
      } else if (verb === 'gib') { const m = state.maker; state.hands[seat] = state.hands[seat].filter((c) => c !== arg); state.hands[m] = sorted(state.mode, [...state.hands[m], arg]); state.known[m][arg] = seat; state.neu[m] = [arg]; state.turn = m; ctx.emit({ type: 'sound', name: 'take' }); }
      else if (verb === 'behalten') pass(state, ctx); else if (verb === 'neu') { ctx.emit({ type: 'say', seat, sound: 'swap', text: both('Neu geben, bitte', 'New deal, please') }); deal(state, ctx); }
      else if (verb === 'unten') { const give = state.hands[seat].filter((c) => c[1] === arg).slice(0, 3); const get = state.kitty.splice(0, 3).map((x) => x.card); state.kitty.push(...give.map((card) => ({ card, by: seat }))); state.hands[seat] = sorted(null, [...state.hands[seat].filter((c) => !give.includes(c)), ...get]); state.neu[seat] = get; ctx.emit({ type: 'say', seat, sound: 'swap', text: both('Ich tausche drei', 'I swap three') }); pass(state, ctx); }
      else if (verb === 'weiter') { state.queue.shift(); if (state.queue.length) state.turn = state.queue[0]; else begin(state, ctx); } else if (verb === 'gegen') { state.gegen = seat; state.aus = [...state.aus, ...mates(state, seat)]; ctx.emit({ type: 'say', seat, sound: 'double', text: both('Allein dagegen!', 'I defend alone!') }); begin(state, ctx); }
    },

    explain(state, seat, id) {
      const [verb, arg] = id.split(':'); const { mode, trick } = state; const hand = state.hands[seat]; const g = (c) => group(mode, c); const pal = mates(state, seat);
      if (verb === 'passen') return both('für drei Stiche reicht dein Blatt eher nicht', 'your hand is unlikely to take three tricks'); if (verb === 'behalten') return both('das Blatt ist gut genug', 'the hand is good enough'); if (verb === 'unten' || verb === 'neu') return both('schlechter kann es kaum werden', 'it can hardly get worse'); if (verb === 'weiter') return both('zu zweit haltet ihr besser dagegen', 'you defend better together'); if (verb === 'gegen') return both('du hast genug hohe Karten', 'you hold enough high cards');
      if (verb === 'allein') return state.will ? both('mit Partner ist es sicherer', 'it is safer with your partner') : both('mit diesem Blatt sind alle fünf Stiche drin', 'this hand can take all five tricks');
      if (verb === 'nehmen' || verb === 'farbe') return arg === 'allein' || (verb === 'farbe' && state.will) ? both('mit diesem Blatt sind alle fünf Stiche drin', 'this hand can take all five tricks') : verb === 'farbe' && (arg === 'N' || arg === 'L') ? both('du hast hohe Karten in mehreren Farben', 'you have high cards in several suits') : both('damit sind drei Stiche wahrscheinlich', 'three tricks are likely with that');
      if (verb === 'gib') return both('die hilft am meisten', 'it helps the most'); if (verb === 'leg') return hand.filter((c) => g(c) === g(arg)).length === 1 && g(arg) !== mode ? both(`danach hast du kein ${SUIT[g(arg)].de} mehr und kannst dort stechen`, `then you are out of ${SUIT[g(arg)].en} and can trump there`) : both('die brauchst du am wenigsten', 'you need it the least'); if (verb !== 'play') return null;
      const rest = [...state.hands.flat(), ...state.kitty.map((x) => x.card)].filter((c) => !hand.includes(c)); const boss = !rest.some((c) => g(c) === g(arg) && height(mode, c) > height(mode, arg));
      if (!trick.length) return boss ? (g(arg) === mode ? both('höher geht es nicht, und es zieht Trümpfe', 'nothing beats it, and it draws trumps') : both('niemand hat eine höhere Karte dieser Farbe', 'nobody has a higher card in this suit')) : g(arg) === mode ? both('so zwingst du die anderen, Trümpfe herzugeben', 'this makes the others give up trumps') : both('damit verlierst du am wenigsten', 'you lose the least with it');
      const best = winner(state); if (beats(mode, arg, best.card)) return trick.length === size(state) - state.aus.length - 1 ? both('damit gehört der Stich dir', 'this wins the trick') : g(arg) === mode && g(trick[0].card) !== mode ? both('du stichst mit Trumpf', 'you trump it') : both('damit liegst du vorn', 'this puts you ahead');
      return pal.includes(best.seat) ? both('der Stich gehört schon deinem Partner', 'your partner is already winning it') : g(arg) !== g(trick[0].card) ? both('die brauchst du am wenigsten', 'you need it the least') : both('gewinnen kannst du ihn nicht, also klein', 'you cannot win it, so play low');
    },

    view(state, seat) {
      const { phase, hands, trick, mode, team, maker, farbe } = state; const over = phase === 'ende'; const play = phase === 'spiel' || phase === 'stich'; const n = hands.length; const duo = teamed(state) && sideCount(state) === 2; const bidding = maker === null; const any = state.sum.some((x) => x);
      const face = (c) => show(c, (state.neu[seat] || []).includes(c) ? { mark: both('neu', 'new') } : isBenny(c) ? { mark: 'Benny' } : farbig(mode) && height(mode, c) === 8 && group(mode, c) === mode ? { mark: both('links', 'left') } : farbig(mode) && height(mode, c) === 9 && group(mode, c) === mode ? { mark: both('rechts', 'right') } : {});
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.map(face) : over ? h.map((c) => show(c)) : hide(h.length, `h${i}-`) })); zones.push({ id: 'trick', kind: 'trick', cards: trick.map((t) => show(t.card, { by: t.seat })) });
      if (phase === 'nehmen' || phase === 'tausch') zones.push({ id: 'oben', kind: 'stack', count: state.kitty.length + 1, cards: [show(state.up)], label: state.los ? both(`zählt als ${SUIT[farbe].de}`, `counts as ${SUIT[farbe].en}`) : both('Trumpf?', 'Trumps?') });
      const seats = hands.map((h, i) => {
        const badges = []; const out = state.aus.includes(i);
        if (bidding) { if (state.said[i]) badges.push({ text: both('passt', 'passed'), tone: 'muted' }); else if (i === state.turn) badges.push({ text: both('überlegt', 'thinking'), tone: 'muted' }); }
        else { if (i === maker) badges.push({ text: state.allein ? both('spielt allein', 'plays alone') : both('Spieler', 'maker'), tone: 'gold' }); if (i === state.gegen) badges.push({ text: both('allein dagegen', 'defends alone'), tone: 'red' }); if (out) badges.push({ text: both('setzt aus', 'sits out'), tone: 'muted' }); else if (play || over) badges.push({ text: stiche(state.tricks[i]), tone: 'muted' }); }
        if (!duo && any) badges.push({ text: both(`ges. ${String(state.sum[i]).replace('-', '−')}`, `total ${String(state.sum[i]).replace('-', '−')}`), tone: 'muted' }); return { cards: h.length, ...(bidding ? {} : { tricks: state.tricks[i] }), badges };
      });
      const facts = []; if (mode) facts.push({ label: both('Trumpf', 'Trumps'), value: modeName(mode), ...(farbig(mode) ? { icon: mode } : {}) }); else facts.push(phase === 'farbe' ? { label: both('Abgelehnt', 'Turned down'), value: kit.SUIT_NAMES[farbe], icon: farbe } : { label: both('Trumpf?', 'Trumps?'), value: kit.SUIT_NAMES[farbe], icon: farbe }); if (maker !== null) facts.push({ label: both('Spieler', 'Maker'), seat: maker });
      const mine = seat >= 0 ? team[seat] : 0; const side = maker === null ? 0 : team[maker]; const t = maker === null ? 0 : sideTricks(state, side);
      const meters = play && maker !== null ? [{ label: seat >= 0 && side === mine ? (duo ? both('Ihr', 'You two') : both('Du', 'You')) : both(names(state, side), names(state, side)), value: t, max: 5, goal: 3, mine: seat >= 0 && side === mine }, { label: seat >= 0 && side !== mine && duo ? both('Ihr', 'You two') : both('Gegenseite', 'Defenders'), value: state.count - t, max: 5, goal: 3, mine: seat >= 0 && side !== mine }] : [];
      const ok = phase === 'spiel' && state.turn === seat ? playable(state, seat) : null;
      return {
        phase: play ? 'play' : over ? 'ende' : 'bid', prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, meters, dealer: state.dealer, ...(ok ? { why: why(state, seat, ok) } : {}), ...(play && state.aus.includes(seat) ? { idle: true } : {}),
        ...(duo ? { score: { left: state.sum[team.indexOf(mine)], right: state.sum[team.indexOf(1 - mine)], op: ':', leftLabel: seat >= 0 ? both('Ihr', 'You') : both(names(state, 0), names(state, 0)), rightLabel: seat >= 0 ? both('Gegner', 'They') : both(names(state, 1), names(state, 1)) } } : {}),
        ...(state.last ? { lastTrick: { winner: state.last.winner, cards: state.last.cards.map((x) => show(x.card, { by: x.seat })) } } : {}),
      };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const { pts, lines, got, lost, foul } = score(state); const { team, maker } = state; const m = team[maker]; const points = team.map((t) => pts[t]); const who = names(state, m, ' und '); const whoEn = names(state, m, ' and '); const alone = state.allein; const teams = teamed(state);
      const feats = team.map((t, i) => (foul >= 0 ? [] : [t !== m && lost && 'abgewehrt', t === m && got === 5 && !state.aus.includes(i) && 'durchmarsch', i === maker && alone && got === 5 && 'allein', state.tricks[i] > 3 && 'vier', t !== m && got < 2 && 'blamage'].filter(Boolean)));
      return {
        points, winners: points.map((_, i) => i).filter((i) => (foul >= 0 ? team[i] !== foul : lost ? team[i] !== m : team[i] === m)), lines, ...(feats.some((f) => f.length) ? { feats } : {}), nextDealer: (state.dealer + 1) % size(state),
        title: foul >= 0 ? both(`Foul: ${s(state.foul)}`, `Foul: ${s(state.foul)}`) : lost ? both(`${who}: aufgelaufen`, `${whoEn}: euchred`) : got === 5 ? both(`Alle fünf Stiche: ${alone ? s(maker) : who}`, `All five tricks: ${alone ? s(maker) : whoEn}`) : farbig(state.mode) ? both(`${SUIT[state.mode].de} gewonnen: ${alone ? s(maker) : who}`, `Won with ${SUIT[state.mode].en}: ${alone ? s(maker) : whoEn}`) : both(`Ohne Trumpf gewonnen: ${alone ? s(maker) : who}`, `Won without trumps: ${alone ? s(maker) : whoEn}`),
        heads: points.map((p) => (teams ? both(`${punkte(p).de} für euch`, `${punkte(p).en} for you`) : p > 0 ? punkte(p) : p < 0 ? both(`${-p} Punkte weg`, `${-p} points off`) : both('Kein Punkt', 'No points'))),
      };
    },

    /** Spielhilfe „Foul“: Falsch bedient heißt zwei Punkte für die andere Seite. */
    foul(state, seat) { if (state.phase === 'spiel') { state.foul = seat; state.phase = 'ende'; state.turn = null; } },

    /** Mischt neu, was seat nicht wissen kann. Die aufgenommene Karte kennen alle, solange der Geber sie nicht gespielt hat. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const n = size(state); const { mode, dealer, genommen } = state; const slots = [];
      for (let i = 0; i < n; i++) if (i !== seat) { const sure = state.hands[i].filter((c) => seat >= 0 && state.known[i][c] === seat); slots.push({ i, sure, cards: state.hands[i].filter((c) => !sure.includes(c)) }); }
      const hidden = state.kitty.map((o, k) => ({ o, k })).filter(({ o }) => seat < 0 || o.by !== seat); const rows = [...slots.map((y) => y.cards), hidden.map(({ o }) => o.card)];
      // Die aufgenommene Karte hat der Geber, außer er hat gezeigt, dass er keinen Trumpf hat. Ob er sie weggelegt hat, weiß nur er: Dann wird hier getauscht.
      const held = genommen && seat !== dealer && !state.lim[dealer][mode] ? slots.findIndex((y) => y.i === dealer && y.cards.length) : -1;
      if (held >= 0 && !rows[held].includes(genommen)) { const last = rows.length - 1; const at = rows[last].indexOf(genommen); const j = rng.int(rows[held].length); [rows[held][j], rows[last][at]] = [genommen, rows[held][j]]; }
      const may = (j, c) => (c === genommen && seat !== dealer ? (held >= 0 ? j === held : j === slots.length) : j >= slots.length || !state.lim[slots[j].i][group(mode, c)]);
      let got = null; for (let k = 0; k < 4 && !got; k++) got = spread(rows.flat(), rows.map((r) => r.length), may, rng); if (!got) { got = rows.map((r) => r.slice()); for (let k = 0; k < 200; k++) { const a = rng.int(got.length); const b = rng.int(got.length); if (a === b || !got[a].length || !got[b].length) continue; const p = rng.int(got[a].length); const q = rng.int(got[b].length); if (may(b, got[a][p]) && may(a, got[b][q])) [got[a][p], got[b][q]] = [got[b][q], got[a][p]]; } }
      slots.forEach((y, k) => { const { i } = y; x.hands[i] = sorted(mode, [...y.sure, ...got[k]]); x.known[i] = Object.fromEntries(y.sure.map((c) => [c, seat])); x.neu[i] = []; }); hidden.forEach(({ k }, j) => { x.kitty[k] = { ...x.kitty[k], card: got.at(-1)[j] }; }); if (seat !== state.turn) x.will = false; return x;
    },
  };

  /** Verteilt Karten zufällig auf Plätze, soweit may(platz, karte) es erlaubt. Geht es nicht auf, wird getauscht, sonst null. */
  function spread(cards, room, may, rng) {
    const n = room.length; const left = room.slice(); const out = room.map(() => []);
    const list = kit.shuffle(cards, rng).map((c) => { const who = []; for (let i = 0; i < n; i++) if (may(i, c)) who.push(i); return { c, who }; }).sort((a, b) => a.who.length - b.who.length);
    for (const { c, who } of list) {
      let all = 0; for (const i of who) all += left[i]; if (all > 0) { let r = rng() * all; let k = -1; for (const i of who) { if (!left[i]) continue; k = i; r -= left[i]; if (r < 0) break; } out[k].push(c); left[k] -= 1; continue; }
      let done = false; for (const i of who) for (let j = 0; j < n && !done; j++) if (left[j]) { const at = out[i].findIndex((y) => may(j, y)); if (at >= 0) { out[j].push(out[i][at]); out[i][at] = c; left[j] -= 1; done = true; } } if (!done) return null;
    }
    return out;
  }
};
