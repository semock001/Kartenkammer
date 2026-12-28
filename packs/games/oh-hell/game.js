/*
 * Oh Hell (Stiche raten). Jeder sagt an, wie viele Stiche er macht, und muss die Zahl genau treffen.
 * Von Runde zu Runde ändert sich, wie viele Karten jeder bekommt: plan() stellt die ganze Partie auf, rounds() nennt ihre Länge.
 *
 * state.phase:  reizen → reihum ansagen, oder alle zugleich (dann sind die Zahlen bis zum Schluss geheim)
 *               zeigen → gleichzeitige Ansagen werden aufgedeckt (automatisch)
 *               trumpf → mit der Hausregel wählt die höchste Ansage den Trumpf
 *               spiel, stich, ende
 * state.art: '' gewöhnliche Runde, 'ohne' ohne Trumpf, 'blind' ansagen, bevor man seine Karten sieht, 'stirn' eine Karte, die nur die anderen sehen
 * state.trump: Farbe oder null. Joker sind die höchsten Trümpfe. Ohne Trumpffarbe bilden sie eine eigene Gruppe X (group).
 */
export default (kit) => {
  const { show, hide } = kit;
  const RANKS = '23456789TJQKA'; const RING = 'DCHS'; const X = 'X';
  const SUIT = { C: { de: 'Kreuz', en: 'clubs' }, S: { de: 'Pik', en: 'spades' }, H: { de: 'Herz', en: 'hearts' }, D: { de: 'Karo', en: 'diamonds' }, X: { de: 'Joker', en: 'jokers' } };
  const both = (a, b) => ({ de: a, en: b }); const s = (i) => `{s${i}}`; const minus = (n) => String(n).replace('-', '−'); const plus = (n) => (n > 0 ? `+${n}` : minus(n));
  const stiche = (n) => both(`${n} ${n === 1 ? 'Stich' : 'Stiche'}`, `${n} ${n === 1 ? 'trick' : 'tricks'}`); const sum = (l) => kit.sum(l, (x) => x || 0);
  const group = (state, c) => (c[0] === X ? state.trump || X : c[0]);
  const height = (state, c) => (c[0] === X ? (c[1] === '1' ? 14 : 13) : RANKS.indexOf(c[1]));
  const isTrump = (state, g) => g === X || (g === state.trump && !!g);
  /** Farben wechseln sich rot und schwarz ab, Trumpf liegt rechts. */
  const sorted = (state, hand) => { const at = RING.indexOf(state.trump || 'S'); const place = (c) => { const g = group(state, c); return g === X ? 9 : (RING.indexOf(g) - at + 7) % 4; }; return hand.slice().sort((a, b) => place(a) - place(b) || height(state, a) - height(state, b)); };

  /* ------------------------------------------------------- Die Partie */
  function pack(manifest, o) { return kit.buildDeck({ ...manifest.deck, jokers: 2 }).filter((c) => (c[0] === X ? o.joker : o.blatt !== 32 || !'23456'.includes(c[1]))); }
  /** Alle Runden der Partie: [{ k: Karten je Spieler, art }]. */
  function plan(n, o) {
    const cards = (o.blatt === 32 ? 32 : 52) + (o.joker ? 2 : 0); const most = Math.min(o.meist || 99, Math.floor(cards / n)); const list = []; const up = Array.from({ length: most }, (_, i) => i + 1); const down = up.slice().reverse(); const again = o.wende === 'jeder' ? n : o.wende === 'zweimal' ? 2 : 1;
    if (o.verlauf === 'hoch') list.push(...up); else if (o.verlauf === 'runter') list.push(...down); else if (o.verlauf === 'gleich') list.push(...Array(2 * n).fill(most));
    else { const [a, b] = o.verlauf === 'runterhoch' ? [down, up] : [up, down]; list.push(...a.slice(0, -1), ...Array(again).fill(a.at(-1)), ...b.slice(1)); }
    const out = list.map((k) => ({ k, art: (o.ohnerunde === 'eins' && k === 1) || (o.ohnerunde === 'gross' && k === most) ? 'ohne' : '' }));
    if (o.sonder) out.push({ k: most, art: 'ohne' }, { k: most, art: 'blind' });
    return out.map((r) => (r.k === 1 && o.einzeln !== 'offen' && r.art !== 'blind' ? { k: 1, art: o.einzeln, ohne: r.art === 'ohne' } : { ...r, ohne: r.art === 'ohne' }));
  }

  /** Verteilt Karten zufällig auf Plätze: room[i] Karten für Platz i, may(i, karte) sagt, ob er sie haben kann. Geht es nicht auf, wird getauscht, sonst null. */
  function spread(cards, room, may, rng) {
    const n = room.length; const left = room.slice(); const out = room.map(() => []);
    const list = kit.shuffle(cards, rng).map((c) => { const who = []; for (let i = 0; i < n; i++) if (may(i, c)) who.push(i); return { c, who }; }).sort((a, b) => a.who.length - b.who.length);
    for (const { c, who } of list) {
      let all = 0; for (const i of who) all += left[i];
      if (all > 0) { let x = rng() * all; let k = -1; for (const i of who) { if (!left[i]) continue; k = i; x -= left[i]; if (x < 0) break; } out[k].push(c); left[k] -= 1; continue; }
      let done = false; for (const i of who) for (let j = 0; j < n && !done; j++) if (left[j]) { const at = out[i].findIndex((x) => may(j, x)); if (at >= 0) { out[j].push(out[i][at]); out[i][at] = c; left[j] -= 1; done = true; } }
      if (!done) return null;
    }
    return out;
  }

  /* ------------------------------------------------------- Was geht? */
  const beats = (state, a, b) => { const g = group(state, a); const q = group(state, b); return g === q ? height(state, a) > height(state, b) : isTrump(state, g) && !isTrump(state, q); };
  function winner(state) { const { trick } = state; let best = trick[0]; for (const t of trick) if (beats(state, t.card, best.card)) best = t; return best; }
  function playable(state, seat) {
    const hand = state.hands[seat]; const { trick, rules } = state; const plain = hand.filter((c) => !isTrump(state, group(state, c))); const trumps = hand.filter((c) => isTrump(state, group(state, c)));
    if (!trick.length) return rules.gesperrt && !state.broken && plain.length ? plain : hand;
    const led = group(state, trick[0].card); const same = hand.filter((c) => group(state, c) === led); if (same.length) return same;
    if (rules.zwang === 'frei' || !trumps.length || isTrump(state, led)) return hand;
    if (rules.zwang === 'ueber') { const best = winner(state).card; const over = trumps.filter((c) => beats(state, c, best)); if (over.length) return over; } return trumps;
  }
  const lastToBid = (state) => state.bids.filter((b) => b === null).length === 1;
  /** Mit dem Haken darf der Letzte die Summe nicht genau aufgehen lassen. Liefert die verbotene Zahl oder -1. */
  function hooked(state) { const { rules, k } = state; if (rules.ansage !== 'reihum' || rules.haken === 'nie' || (rules.haken === 'mehr' && k === 1) || !lastToBid(state)) return -1; return k - sum(state.bids); }

  /* ------------------------------------------------------------ Ablauf */
  const order = (state) => state.hands.map((_, i) => (state.dealer + 1 + i) % state.hands.length);
  function best(state) { let b = -1; for (const i of order(state)) if (b < 0 || state.bids[i] > state.bids[b]) b = i; return b; }
  function afterBids(state, ctx) {
    if (state.rules.trumpf === 'ansage' && !state.ohne) { state.phase = 'trumpf'; state.turn = best(state); return; }
    begin(state, ctx);
  }
  function begin(state, ctx) {
    state.seen = true; state.phase = 'spiel'; state.turn = state.rules.erster === 'hoch' ? best(state) : state.rules.erster === 'geber' ? state.dealer : order(state)[0]; ctx.emit({ type: 'sound', name: 'done' });
  }
  function limit(state, seat, g, low, high) { const old = state.lim[seat][g] || [0, 99]; state.lim[seat][g] = [Math.max(old[0], low), Math.min(old[1], high)]; }
  /** Was alle aus dieser Karte über die übrigen schließen können. */
  function learn(state, seat, card) {
    const { trick, rules } = state; const g = group(state, card); const none = (q) => limit(state, seat, q, 1, 0); const top = state.trump || X;
    if (!trick.length) { if (rules.gesperrt && !state.broken && isTrump(state, g)) for (const q of 'CSHD') if (q !== state.trump) none(q); return; }
    const led = group(state, trick[0].card); if (g === led) return; none(led); if (rules.zwang === 'frei' || isTrump(state, led)) return;
    if (!isTrump(state, g)) none(top); else if (rules.zwang === 'ueber') { const b = winner(state).card; if (isTrump(state, group(state, b)) && !beats(state, card, b)) limit(state, seat, top, 0, height(state, b)); }
  }
  function put(state, seat, card, ctx) {
    learn(state, seat, card); state.hands[seat] = state.hands[seat].filter((c) => c !== card); state.trick.push({ seat, card }); state.played[seat].push(card);
    if (isTrump(state, group(state, card)) && !state.broken) { state.broken = true; if (state.rules.gesperrt && state.trick.length > 1) ctx.emit({ type: 'bonus', seat, sound: 'close', text: both('Trumpf ist offen', 'Trumps are broken') }); }
    if (state.trick.length === state.hands.length) { state.phase = 'stich'; state.turn = null; } else state.turn = (seat + 1) % state.hands.length;
  }
  function collect(state, ctx) {
    const w = winner(state).seat; state.tricks[w] += 1; state.count += 1; state.last = { winner: w, cards: state.trick }; state.trick = []; state.turn = w; state.phase = 'spiel'; ctx.emit({ type: 'trick', seat: w });
    if (state.tricks[w] === state.bids[w]) ctx.emit({ type: 'bonus', seat: w, sound: 'done', text: both(`${state.bids[w]} von ${state.bids[w]}`, `${state.bids[w]} of ${state.bids[w]}`) }); else if (state.tricks[w] === state.bids[w] + 1) ctx.emit({ type: 'bonus', seat: w, sound: 'bust', text: both('Einer zu viel', 'One too many') });
    if (state.hands.every((h) => !h.length)) { state.phase = 'ende'; state.turn = null; }
  }

  /* -------------------------------------------------------- Abrechnung */
  /** Was eine getroffene Ansage bringt. */
  function prize(rules, bid, k) {
    if (bid === 0 && rules.null !== 'gleich') return rules.null === 'fuenf' ? 5 : 5 + k;
    const v = { zehn: 10 + bid, zwanzig: 20 + 10 * bid, quadrat: 10 + bid * bid, mal: bid ? 10 * bid : 10, fuenf: 5 + bid }[rules.wertung]; return v + (rules.voll && k > 1 && bid === k ? 10 : 0);
  }
  /** Punkte eines Spielers, der bid angesagt und got geholt hat. */
  function points(rules, bid, got, k) {
    if (bid === got) return prize(rules, bid, k); const off = Math.abs(bid - got);
    return { nichts: 0, stiche: got, je1: -off, zehn: -10, gleich: -prize(rules, bid, k), je10: -10 * off }[rules.strafe];
  }

  /* ------------------------------------------------------------- Texte */
  function prompt(state, seat) {
    const { phase, turn, trick } = state;
    if (phase === 'ende') return both('Runde beendet', 'Round over'); if (phase === 'zeigen') return both('Alle haben sich entschieden', 'Everyone has decided');
    if (phase === 'stich') { const w = winner(state).seat; return w === seat ? both('Der Stich geht an dich', 'You take the trick') : both(`Der Stich geht an ${s(w)}`, `${s(w)} takes the trick`); }
    if (phase === 'reizen') {
      if (state.rules.ansage === 'gleich' ? seat < 0 || state.bids[seat] !== null : turn !== seat) return state.rules.ansage === 'gleich' ? both('Die anderen überlegen noch', 'The others are still thinking') : both(`${s(turn)} sagt an`, `${s(turn)} is bidding`);
      if (state.k === 1) return state.art === 'stirn' ? both('Schlägt deine Karte die der anderen?', 'Does your card beat the others?') : both('Holst du den einen Stich?', 'Will you take the one trick?'); return both('Wie viele Stiche machst du genau?', 'Exactly how many tricks will you take?');
    }
    if (phase === 'trumpf') return turn === seat ? both('Du hast am höchsten angesagt: Was ist Trumpf?', 'You bid highest: what are trumps?') : both(`${s(turn)} wählt den Trumpf`, `${s(turn)} is choosing trumps`);
    if (state.k === 1) return both('Alle legen ihre Karte', 'Everyone plays their card'); if (turn !== seat) return both(`${s(turn)} ist dran`, `${s(turn)} to play`); if (!trick.length) return both('Du spielst aus', 'You lead');
    const led = group(state, trick[0].card); const name = SUIT[led]; if (state.hands[seat].some((c) => group(state, c) === led)) return both(`Du bist dran: ${name.de} bedienen`, `Your turn: follow ${name.en}`);
    const trumps = state.hands[seat].some((c) => isTrump(state, group(state, c))) && !isTrump(state, led); return trumps ? both(`Kein ${name.de}: Stich mit Trumpf oder wirf ab`, `No ${name.en}: trump it or throw off`) : both(`Kein ${name.de}: Wirf eine Karte ab`, `No ${name.en}: throw off a card`);
  }
  function tip(state, seat) {
    const { phase, turn, trick, rules, k } = state; const hand = state.hands[seat]; if (!hand) return null; const n = state.hands.length;
    if (phase === 'reizen') {
      if (state.bids[seat] !== null || (rules.ansage === 'reihum' && turn !== seat)) return null; const bad = hooked(state);
      if (state.art === 'stirn') return both('Deine Karte sehen nur die anderen. Liegt dort schon hoher Trumpf, ist null die sichere Ansage.', 'Only the others can see your card. If one of them shows a high trump, zero is the safe bid.');
      if (state.art === 'blind') return both(`Blinde Runde: Du siehst deine Karten erst nach der Ansage. Im Schnitt holt jeder ${minus((k / n).toFixed(1)).replace('.', ',')} Stiche.`, `Blind round: you see your cards only after bidding. On average everyone takes ${(k / n).toFixed(1)} tricks.`);
      if (bad >= 0 && bad <= k) return both(`Du bist zuletzt dran. ${bad} ist verboten, damit die Summe nicht genau aufgeht.`, `You bid last. ${bad} is not allowed, so that the total cannot come out even.`);
      if (rules.trumpf === 'ansage' && !state.ohne) return both('Trumpf wählt, wer am höchsten ansagt. Hast du eine lange, hohe Farbe, lohnt sich ein Stich mehr.', 'The highest bidder picks trumps. With one long, high suit it pays to bid one more.');
      return state.trump ? both('Zähl hohe Trümpfe und Asse. Je mehr Karten im Spiel sind, desto eher wird ein Ass gestochen.', 'Count high trumps and aces. The more cards there are, the likelier an ace gets trumped.') : both('Ohne Trumpf gewinnen Asse sicher, Könige oft. Kleine Karten holen nur Stiche, wenn die anderen die Farbe nicht mehr haben.', 'Without trumps aces win for sure and kings often. Low cards win only when the others have run out of the suit.');
    }
    if (phase === 'trumpf') return turn === seat ? both('Nimm die Farbe, in der du die meisten und höchsten Karten hast.', 'Take the suit in which you have the most and highest cards.') : null;
    if (phase !== 'spiel' || turn !== seat || k === 1) return null; const left = state.bids[seat] - state.tricks[seat]; const follow = trick.length && hand.some((c) => group(state, c) === group(state, trick[0].card));
    if (left < 0) return both('Deine Ansage ist verfehlt. Jetzt kannst du den anderen ihre verderben.', 'You have missed your bid. Now you can spoil it for the others.');
    if (left > hand.length) return both('So viele Stiche gibt es nicht mehr. Nimm den anderen wenigstens welche weg.', 'There are not that many tricks left. At least take some away from the others.');
    if (!left) return !trick.length ? both('Du hast genug Stiche. Spiel klein aus, damit ein anderer den Stich nimmt.', 'You have enough tricks. Lead low, so that somebody else takes it.') : follow ? both('Du willst keinen Stich mehr. Bleib unter der höchsten Karte.', 'You want no more tricks. Stay below the highest card.') : both('Gute Gelegenheit, eine hohe Karte loszuwerden.', 'A good moment to get rid of a high card.');
    const more = left === 1 ? both('Dir fehlt noch ein Stich.', 'You need one more trick.') : both(`Dir fehlen noch ${left} Stiche.`, `You need ${left} more tricks.`);
    if (left === hand.length) return both(`${more.de} Du musst jetzt alle gewinnen.`, `${more.en} You have to win them all now.`); return !trick.length ? both(`${more.de} Hohe Karten gewinnen am ehesten, solange noch alle bedienen.`, `${more.en} High cards win best while everyone can still follow.`) : both(`${more.de} Passt es hier nicht, leg klein und warte auf den nächsten.`, `${more.en} If this one does not suit you, play low and wait.`);
  }
  function why(state, seat, ok) {
    const out = {}; const { trick } = state; const led = trick.length ? group(state, trick[0].card) : null; const same = led && state.hands[seat].some((c) => group(state, c) === led);
    for (const c of state.hands[seat]) { if (ok.includes(c)) continue; out[c] = !led ? both('Trumpf ist noch gesperrt: Erst muss jemand damit stechen', 'Trumps are still closed: somebody has to trump first') : same ? both(`Du musst ${SUIT[led].de} bedienen`, `You must follow ${SUIT[led].en}`) : isTrump(state, group(state, c)) ? both('Du musst höher trumpfen, wenn du kannst', 'You must trump higher if you can') : both('Du musst stechen, wenn du kannst', 'You must trump if you can'); }
    return out;
  }
  const hiddenOwn = (state) => !state.seen && state.art !== '';

  return {
    /* Für ai.js und Tests */
    group, height, isTrump, playable, hooked, points, prize, plan, best,

    /** Länge der Partie: hängt von den Hausregeln und der Spielerzahl ab. */
    rounds: ({ players, options }) => plan(players, options).length,

    /** Wird nur ein Teil der Partie gespielt (Tagesaufgabe), dann die Mitte, dort ist am meisten los. */
    setup(ctx) {
      const n = ctx.players; const o = ctx.options; const all = plan(n, o); const short = Math.max(0, all.length - (ctx.rounds || all.length)); const now = all[((short >> 1) + ctx.round - 1) % all.length]; const empty = Array.from({ length: n }, () => []); const cards = kit.shuffle(pack(ctx.manifest, o), ctx.rng); const { k } = now;
      const rules = { trumpf: o.trumpf, gesperrt: o.gesperrt, zwang: o.zwang, haken: o.haken, ansage: o.ansage, erster: o.erster, wertung: o.wertung, strafe: o.strafe, null: o.null, voll: o.voll };
      const state = {
        phase: 'reizen', k, art: now.art === 'ohne' ? '' : now.art, ohne: now.ohne, seen: true, nr: ctx.round, von: ctx.rounds || all.length, hands: empty.map(() => []), rest: [], up: null, trump: null, turn: null, trick: [], last: null, count: 0, broken: false, dealer: ctx.dealer, rules,
        bids: empty.map(() => null), tricks: empty.map(() => 0), played: empty.map(() => []), lim: empty.map(() => ({})), sum: (ctx.totals || empty.map(() => 0)).slice(), serie: ctx.carry?.serie?.length === n && ctx.round > 1 ? ctx.carry.serie.slice() : empty.map(() => 0),
      };
      cards.slice(0, n * k).forEach((c, i) => state.hands[(ctx.dealer + 1 + i) % n].push(c)); state.rest = cards.slice(n * k);
      if (!state.ohne && o.trumpf === 'aufdecken' && state.rest.length) { state.up = state.rest.shift(); state.trump = state.up[0] === X ? null : state.up[0]; }
      if (!state.ohne && o.trumpf === 'reihum') state.trump = 'CDHS'[(ctx.round - 1) % 4]; if (!state.ohne && o.trumpf === 'reihumohne') state.trump = ['C', 'D', 'H', 'S', null][(ctx.round - 1) % 5];
      state.hands = state.hands.map((h) => sorted(state, h)); state.seen = state.art === ''; state.turn = order(state)[0]; ctx.emit({ type: 'deal' }); if (state.up) ctx.emit({ type: 'flip' }); return state;
    },

    turn(state) {
      const { phase } = state; if (phase === 'reizen' && state.rules.ansage === 'gleich') return state.bids.map((_, i) => i).filter((i) => state.bids[i] === null);
      return ['stich', 'zeigen', 'ende'].includes(phase) || this.auto(state) ? null : state.turn;
    },
    auto(state) {
      if (state.phase === 'stich') return { id: 'stich', delay: 1000 }; if (state.phase === 'zeigen') return { id: 'zeigen', delay: 700 };
      if (state.phase === 'reizen' && state.k === 1 && hooked(state) >= 0 && hooked(state) < 2) return { id: 'bleibt', delay: 1100 };   // mit dem Haken bleibt dem Letzten nur eine Zahl
      if (state.phase === 'spiel' && state.k === 1) return { id: 'lege', delay: 650 };                                          // eine einzige Karte: da gibt es nichts zu entscheiden
      return null;
    },

    legal(state, seat) {
      const { phase, k } = state;
      if (phase === 'reizen') { if (state.bids[seat] !== null || (state.rules.ansage === 'reihum' && state.turn !== seat)) return []; const bad = hooked(state); return Array.from({ length: k + 1 }, (_, x) => x).filter((x) => x !== bad).map((x) => ({ id: `bid:${x}`, label: String(x), tone: 'blue', order: x })); }
      if (seat !== state.turn) return [];
      if (phase === 'trumpf') return [...'CSHD'].map((x) => ({ id: `trumpf:${x}`, label: kit.SUIT_NAMES[x], icon: x, group: both('Trumpf wählen', 'Choose trumps') })).concat({ id: 'trumpf:N', label: both('Ohne Trumpf', 'No trumps'), tone: 'muted', group: both('Trumpf wählen', 'Choose trumps') });
      return phase === 'spiel' && k > 1 ? playable(state, seat).map((card) => ({ id: `play:${card}`, card })) : [];
    },
    /** Die Zahl, die der Haken verbietet, steht ohne Spielhilfe an ihrem Platz. */
    tempting(state, seat) {
      if (state.phase !== 'reizen' || state.turn !== seat) return []; const bad = hooked(state); if (bad < 0 || bad > state.k) return [];
      return [{ id: `bid:${bad}`, label: String(bad), tone: 'blue', order: bad, why: both(`Die Summe darf nicht genau ${state.k} sein`, `The total must not be exactly ${state.k}`) }];
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':');
      if (verb === 'play') put(state, seat, arg, ctx); else if (verb === 'lege') put(state, state.turn, state.hands[state.turn][0], ctx); else if (verb === 'stich') collect(state, ctx);
      else if (verb === 'bleibt') { const i = state.turn; const x = 1 - hooked(state); state.bids[i] = x; ctx.emit({ type: 'say', seat: i, sound: 'bid', text: String(x) }); ctx.emit({ type: 'bonus', seat: i, text: both(`Nur ${x} ist erlaubt`, `Only ${x} is allowed`) }); afterBids(state, ctx); }
      else if (verb === 'bid') {
        state.bids[seat] = Number(arg); const done = state.bids.every((b) => b !== null);
        if (state.rules.ansage === 'gleich') { ctx.emit({ type: 'sound', name: 'knock' }); if (done) { state.phase = 'zeigen'; state.turn = null; } return; }
        ctx.emit({ type: 'say', seat, sound: 'bid', text: String(arg) }); if (done) afterBids(state, ctx); else state.turn = (seat + 1) % state.hands.length;
      } else if (verb === 'zeigen') { state.bids.forEach((b, i) => ctx.emit({ type: 'say', seat: i, sound: 'bid', text: String(b) })); afterBids(state, ctx); }
      else if (verb === 'trumpf') { state.trump = arg === 'N' ? null : arg; state.hands = state.hands.map((h) => sorted(state, h)); ctx.emit({ type: 'say', seat, sound: 'announce', text: arg === 'N' ? both('Ohne Trumpf!', 'No trumps!') : both(`${SUIT[arg].de}!`, `${kit.SUIT_NAMES[arg].en}!`) }); begin(state, ctx); }
    },

    explain(state, seat, id) {
      const [verb, arg] = id.split(':'); const { trick } = state; const hand = state.hands[seat]; if (verb === 'trumpf') return both('da hast du am meisten zu bieten', 'that is your strongest suit');
      if (verb === 'bid') return state.art === 'stirn' ? (arg === '1' ? both('höher als die anderen Karten bist du wohl', 'your card is probably higher than theirs') : both('eine der anderen Karten ist schon hoch genug', 'one of the other cards is high enough already')) : state.art === 'blind' ? both('das ist der Durchschnitt', 'that is the average') : both('so viele holt dieses Blatt am häufigsten', 'that is what this hand takes most often');
      if (verb !== 'play') return null; const left = state.bids[seat] - state.tricks[seat]; const others = [...state.hands.flat(), ...state.rest].filter((c) => !hand.includes(c)); const boss = !others.some((c) => group(state, c) === group(state, arg) && height(state, c) > height(state, arg));
      if (!trick.length) return left > 0 ? (boss ? both('niemand hat eine höhere Karte dieser Farbe', 'nobody has a higher card in this suit') : both('damit hast du gute Chancen auf den Stich', 'this has a fair chance of winning')) : both('den nimmt wahrscheinlich ein anderer', 'somebody else will probably take it');
      const wins = beats(state, arg, winner(state).card); const lastOne = trick.length === state.hands.length - 1; const led = group(state, trick[0].card);
      if (wins) return left > 0 ? (lastOne ? both('damit holst du den Stich sicher', 'this wins the trick for sure') : both('den Stich brauchst du noch', 'you need this trick')) : both('darunter kommst du nicht', 'you cannot get below it');
      if (group(state, arg) !== led) return left > 0 ? both('die nützt dir nichts mehr', 'it is of no use to you') : both('so wirst du eine gefährliche Karte los', 'this gets rid of a dangerous card'); return left > 0 ? both('hier gewinnst du nicht, also spar die hohen Karten', 'you will not win this one, so save your high cards') : both('damit bleibst du drunter', 'this stays below');
    },

    view(state, seat) {
      const { phase, hands, trick, rules, k } = state; const over = phase === 'ende'; const n = hands.length; const play = phase === 'spiel' || phase === 'stich'; const secret = rules.ansage === 'gleich' && (phase === 'reizen' || phase === 'zeigen'); const blind = hiddenOwn(state); const any = state.sum.some((x) => x);
      const face = (c) => show(c, c[0] === X ? { mark: c[1] === '1' ? both('groß', 'big') : both('klein', 'small') } : {});
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? (blind ? hide(h.length, `h${i}-`) : h.map(face)) : over || (state.art === 'stirn' && seat >= 0) ? h.map((c) => show(c)) : hide(h.length, `h${i}-`), ...(i === seat && k <= 2 && !over ? { big: true } : {}) }));
      zones.push({ id: 'trick', kind: 'trick', cards: trick.map((t) => show(t.card, { by: t.seat })) });
      if (state.up) zones.push({ id: 'trumpf', kind: 'stack', count: state.rest.length + 1, cards: [show(state.up)], label: both('Trumpf', 'Trumps') });
      const seats = hands.map((h, i) => {
        const badges = []; const b = state.bids[i]; const t = state.tricks[i];
        if (b === null) { if (phase === 'reizen') badges.push({ text: rules.ansage === 'gleich' ? both('überlegt', 'thinking') : i === state.turn ? both('sagt an', 'bidding') : both('wartet', 'waiting'), tone: 'muted' }); } else if (secret) badges.push({ text: i === seat ? both(`angesagt: ${b}`, `bid ${b}`) : both('hat gewählt', 'has decided'), tone: 'green' });
        else badges.push(play || over ? { text: both(`${t} von ${b}`, `${t} of ${b}`), tone: t === b ? 'green' : t > b ? 'red' : 'blue' } : { text: both(`sagt ${b}`, `bids ${b}`), tone: 'blue' });
        if (any) badges.push({ text: both(`ges. ${minus(state.sum[i])}`, `total ${minus(state.sum[i])}`), tone: 'muted' }); return { cards: h.length, tricks: t, badges };
      });
      const facts = []; const known = secret ? [] : state.bids.filter((b) => b !== null); const pending = rules.trumpf === 'ansage' && !state.ohne && (phase === 'reizen' || phase === 'zeigen' || phase === 'trumpf');
      facts.push({ label: both('Trumpf', 'Trumps'), ...(pending ? { value: both('höchste Ansage wählt', 'highest bid chooses') } : state.trump ? { value: kit.SUIT_NAMES[state.trump], icon: state.trump } : { value: both('keiner', 'none') }) });
      if (known.length) { const all = sum(known); const diff = all - k; facts.push({ label: both('Angesagt', 'Bids'), value: known.length < n || !diff ? both(`${all} von ${k}`, `${all} of ${k}`) : both(`${all} von ${k}, ${Math.abs(diff)} zu ${diff > 0 ? 'viel' : 'wenig'}`, `${all} of ${k}, ${Math.abs(diff)} too ${diff > 0 ? 'many' : 'few'}`) }); }
      if (state.art) facts.push({ label: both('Runde', 'Round'), value: state.art === 'stirn' ? both('Karte an der Stirn', 'card on the forehead') : both('blind angesagt', 'blind bids') });
      const ok = phase === 'spiel' && k > 1 && state.turn === seat ? playable(state, seat) : null;
      return { phase: play ? 'play' : over ? 'ende' : 'bid', prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, ...(ok ? { why: why(state, seat, ok) } : {}), ...(state.last ? { lastTrick: { winner: state.last.winner, cards: state.last.cards.map((t) => show(t.card, { by: t.seat })) } } : {}) };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const { bids, tricks, rules, k, foul } = state;
      if (foul != null) {
        const pts = bids.map((b, i) => (i === foul ? Math.min(0, points(rules, b, b ? 0 : 1, k)) : prize(rules, b, k)));
        return { points: pts, winners: bids.map((_, i) => i).filter((i) => i !== foul), carry: { serie: state.serie.map((x, i) => (i === foul ? 0 : x)) }, title: both(`Foul: ${s(foul)}`, `Foul: ${s(foul)}`), lines: pts.map((v, i) => ({ label: i === foul ? both(`${s(i)}: falsche Karte gespielt`, `${s(i)}: played a wrong card`) : both(`${s(i)}: ${bids[i]} angesagt, gilt als getroffen`, `${s(i)}: bid ${bids[i]}, counts as right`), value: plus(v) })), heads: pts.map((_, i) => (i === foul ? both('Foul! Die Runde ist weg', 'Foul! The round is gone') : both('Glück gehabt!', 'Lucky you!'))) };
      }
      const hit = bids.map((b, i) => b === tricks[i]); const pts = bids.map((b, i) => points(rules, b, tricks[i], k)); const n = hit.filter(Boolean).length; const serie = hit.map((x, i) => (x ? state.serie[i] + 1 : 0));
      const feats = hit.map((x, i) => [x && serie[i] >= 3 && 'dreimal', x && bids[i] >= 5 && 'fuenf', x && state.nr === state.von && state.von >= 7 && serie[i] >= state.von && 'makellos', x && !bids[i] && k >= 5 && 'null', x && n === 1 && 'einzig'].filter(Boolean));
      return {
        points: pts, winners: hit.map((_, i) => i).filter((i) => hit[i]), ...(feats.some((f) => f.length) ? { feats } : {}), carry: { serie },
        title: n === 0 ? both('Niemand hat getroffen', 'Nobody was right') : n === 1 ? both(`Nur ${s(hit.indexOf(true))} hat getroffen`, `Only ${s(hit.indexOf(true))} was right`) : both(`${n} von ${hit.length} haben getroffen`, `${n} out of ${hit.length} were right`),
        lines: bids.map((b, i) => ({ label: both(`${s(i)}: ${b} angesagt, ${tricks[i]} geholt`, `${s(i)}: bid ${b}, took ${tricks[i]}`), value: plus(pts[i]) })),
        heads: hit.map((x, i) => { const off = tricks[i] - bids[i]; return x ? both('Genau getroffen!', 'Exactly right!') : Math.abs(off) === 1 ? (off > 0 ? both('Einer zu viel', 'One too many') : both('Einer zu wenig', 'One too few')) : both(`${Math.abs(off)} Stiche daneben`, `${Math.abs(off)} tricks off`); }),
      };
    },

    /** Spielhilfe „Foul“: Eine falsche Karte beendet die Runde, die Ansagen der anderen gelten als getroffen. */
    foul(state, seat) { if (state.phase === 'spiel') { state.foul = seat; state.phase = 'ende'; state.turn = null; } },

    /** Mischt neu, was seat nicht wissen kann: fremde Hände, das eigene Blatt in blinden Runden und den Rest vom Stapel. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const n = state.hands.length; const blind = hiddenOwn(state); const slots = [];
      for (let i = 0; i < n; i++) if (i === seat ? blind : state.art !== 'stirn' || seat < 0) slots.push(i);
      const may = (j, c) => { const l = j < slots.length && state.lim[slots[j]][group(state, c)]; if (!l) return true; const h = height(state, c); return h >= l[0] && h <= l[1]; };
      const rows = [...slots.map((i) => state.hands[i]), state.rest]; let got = null; for (let j = 0; j < 4 && !got; j++) got = spread(rows.flat(), rows.map((r) => r.length), may, rng);
      if (!got) { got = rows.map((r) => r.slice()); const full = got.map((_, j) => j).filter((j) => got[j].length); for (let j = 0; j < 500; j++) { const a = rng.pick(full); const b = rng.pick(full); if (a === b) continue; const p = rng.int(got[a].length); const q = rng.int(got[b].length); const c = got[a][p]; const d = got[b][q]; if (may(b, c) && may(a, d)) { got[a][p] = d; got[b][q] = c; } } }
      slots.forEach((i, j) => { x.hands[i] = sorted(state, got[j]); }); x.rest = got.at(-1);
      if (state.rules.ansage === 'gleich' && (state.phase === 'reizen' || state.phase === 'zeigen')) x.bids = state.bids.map((b, i) => (b === null || i === seat ? b : rng.int(state.k + 1)));   // noch geheim
      return x;
    },
  };
};
