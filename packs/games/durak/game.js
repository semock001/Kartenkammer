/*
 * Durak. Einer greift an, sein linker Nachbar wehrt ab, die anderen legen nach. Wer am Ende noch Karten hat, ist der Durak.
 *
 * state.phase:  angriff   → ang legt die erste Karte
 *               abwehr    → opfer schlägt, schiebt weiter oder nimmt auf
 *               nachlegen → alles ist geschlagen, darf nennt die Sitze, die noch etwas dazulegen könnten (alle zugleich)
 *               zugabe    → opfer nimmt auf, die anderen dürfen noch etwas mitgeben
 *               pruefen   → nur mit Schummeln: Hat der Verteidiger ehrlich geschlagen?
 *               bito, nehmen → die Karten kommen weg oder auf die Hand, danach wird aufgefüllt (automatisch)
 *               ende
 * paare = [{ a, d, von }]: Angriffskarte, Karte darüber oder null, wer angegriffen hat. dazu: nachgelegt, falsch: mit einem Wert, der gar nicht lag.
 * stock wird vorn gezogen, ganz hinten liegt die offene Trumpfkarte. known = { Karte: Sitz } sind Handkarten, die alle gesehen haben.
 */
export default (kit) => {
  const { show, hide, cardName } = kit;
  const ORDER = '23456789TJQKA';
  const WORDS = {
    2: ['Zwei', 'Zweien', 'two', 'twos'], 3: ['Drei', 'Dreien', 'three', 'threes'], 4: ['Vier', 'Vieren', 'four', 'fours'], 5: ['Fünf', 'Fünfen', 'five', 'fives'],
    6: ['Sechs', 'Sechsen', 'six', 'sixes'], 7: ['Sieben', 'Siebenen', 'seven', 'sevens'], 8: ['Acht', 'Achten', 'eight', 'eights'], 9: ['Neun', 'Neunen', 'nine', 'nines'],
    T: ['Zehn', 'Zehnen', 'ten', 'tens'], J: ['Bube', 'Buben', 'jack', 'jacks'], Q: ['Dame', 'Damen', 'queen', 'queens'], K: ['König', 'Könige', 'king', 'kings'], A: ['Ass', 'Asse', 'ace', 'aces'],
  };
  const COUNT = { de: ['', 'eine', 'zwei', 'drei', 'vier'], en: ['', 'one', 'two', 'three', 'four'] };
  const joker = (c) => c[0] === 'X';
  const wert = (c) => (joker(c) ? 'X' : c[1]);                    // Joker haben keinen Wert, zu dem man etwas nachlegen könnte
  const rot = (c) => c[0] === 'H' || c[0] === 'D' || c === 'X1.0';
  const height = (c) => (joker(c) ? 13 : ORDER.indexOf(c[1]));
  /** „die Herz-7“, „das Herz-Ass“, „den Joker“ */
  const den = (c) => { const n = cardName(c); return { de: `${joker(c) || 'JK'.includes(c[1]) ? 'den' : c[1] === 'A' ? 'das' : 'die'} ${n.de.replace(/Bube$/, 'Buben')}`, en: `the ${joker(c) ? 'joker' : n.en.replace(/^[JQKA]\w+/, (w) => w.toLowerCase()).replace(/\w+$/, (w) => w.toLowerCase())}` }; };

  /** Schlägt d die Karte a? */
  function beats(o, trumpf, a, d) {
    if (joker(d)) return o.joker === 'farbe' ? !joker(a) && rot(a) === rot(d) : !joker(a) || d === 'X1.0';
    if (joker(a)) return false;
    if (a[0] === d[0]) return height(d) > height(a);
    return d[0] === trumpf && !(o.pik && a[0] === 'S');
  }
  const strong = (state, c) => (joker(c) ? 40 : c[0] === state.trumpf ? 20 : 0) + height(c);
  const sorted = (state, hand) => hand.slice().sort((a, b) => strong(state, a) - strong(state, b) || (a < b ? -1 : 1));

  /* ------------------------------------------------------------ Sitze */
  const seats = (state) => state.hands.map((_, s) => s);
  const friends = (state, a, b) => a === b || (!!state.teams && state.teams[a] === state.teams[b]);
  /** Der Nächste im Uhrzeigersinn, der noch Karten hat und ok ist. */
  const after = (state, seat, ok = () => true) => { const n = state.hands.length; for (let k = 1; k <= n; k++) { const s = (seat + k) % n; if (state.hands[s].length && ok(s)) return s; } return null; };
  const foe = (state, seat) => after(state, seat, (s) => !friends(state, s, seat));
  const open = (state) => state.paare.map((p, i) => i).filter((i) => !state.paare[i].d);
  const table = (state) => state.paare.flatMap((p) => (p.d ? [p.a, p.d] : [p.a]));

  /** So viele Angriffskarten sind höchstens erlaubt, egal wie viele der Verteidiger hat. */
  const cap = (state) => Math.min(state.o.grenze === 'sechs' ? 6 : 99, state.o.erste5 && !state.weg.length ? 5 : 99);

  /* ------------------------------------------------------------ Ablauf */
  function begin(state, seat) {
    state.phase = 'angriff'; state.ang = seat; state.opfer = foe(state, seat); state.paare = []; state.darf = []; state.fragt = []; state.nimmt = false; state.zug += 1;
    state.fertig = state.hands.map(() => null); state.gesperrt = []; state.grenze = Math.min(cap(state), state.hands[state.opfer].length);
  }

  /** Eine Karte aus der Hand auf den Tisch. */
  function leave(state, seat, card) { state.hands[seat] = state.hands[seat].filter((c) => c !== card); delete state.known[card]; if (!state.hands[seat].length) state.leer.push(seat); }
  function back(state, seat, cards) { state.hands[seat] = sorted(state, [...state.hands[seat], ...cards]); for (const c of cards) state.known[c] = seat; if (cards.length) state.leer = state.leer.filter((s) => s !== seat); }

  /** Karten, die seat ehrlich nachlegen kann. */
  function addable(state, seat) { const there = new Set(table(state).map(wert)); return state.hands[seat].filter((c) => !joker(c) && there.has(wert(c))); }

  /** Wer darf und kann noch nachlegen? Wer schon „Fertig“ gesagt hat, wird erst wieder gefragt, wenn ein neuer Wert liegt, zu dem er etwas hat. */
  function throwers(state) {
    const { o, ang, opfer, fertig } = state; if (state.paare.length >= state.grenze || o.nachlegen === 'keiner') return [];
    const n = state.hands.length; const left = after(state, opfer); let right = null; for (let k = 1; k < n && right == null; k++) { const s = (opfer - k + n) % n; if (state.hands[s].length || s === ang) right = s; }
    const list = seats(state).map((k) => (ang + k) % n).filter((s) => {
      if (friends(state, s, opfer) || !state.hands[s].length || state.gesperrt.includes(s)) return false;
      if (o.nachlegen === 'angreifer' ? s !== ang : o.nachlegen === 'nachbarn' && ![ang, left, right].includes(s)) return false;
      if (o.schummeln && !state.nimmt && fertig[s] == null) return true;
      return addable(state, s).some((c) => !(fertig[s] || '').includes(wert(c)));
    });
    return o.vorrang && list.includes(ang) ? [ang] : list;
  }

  /** Nach jeder Karte, wenn nichts mehr offen ist (oder der Verteidiger aufnimmt): Legt noch jemand nach? */
  function settle(state) {
    if (decided(state)) { finish(state); return; }
    if (!state.nimmt && open(state).length) { state.phase = 'abwehr'; state.darf = []; return; }
    state.darf = throwers(state);
    if (state.darf.length) state.phase = state.nimmt ? 'zugabe' : 'nachlegen';
    else if (state.nimmt) state.phase = 'nehmen';
    else if (state.o.schummeln && !state.geprueft) { state.phase = 'pruefen'; state.fragt = seats(state).filter((s) => !friends(state, s, state.opfer) && !state.raus.includes(s)); } else state.phase = 'bito';
  }
  function take(state) { state.nimmt = true; state.fertig = state.hands.map(() => null); if (state.o.zugabe) settle(state); else if (decided(state)) finish(state); else { state.darf = []; state.phase = 'nehmen'; } }

  /** Stapel leer und alle anderen fertig: Kann der Verteidiger seine Karten gar nicht mehr loswerden, steht der Durak fest. */
  function decided(state) {
    if (state.stock.length || !state.paare.length) return false; const mine = seats(state).filter((s) => friends(state, s, state.opfer));
    return seats(state).every((s) => mine.includes(s) || !state.hands[s].length) && kit.sum(mine, (s) => state.hands[s].length) > (state.nimmt ? -1 : open(state).length);
  }

  /** Nach dem Angriff: auffüllen, aussteigen, weitergeben. */
  function wrap(state, ctx) {
    const { ang, opfer, nimmt } = state; const n = state.hands.length; const cards = table(state);
    const lowest = state.paare.filter((p) => !p.d && wert(p.a) === state.niedrig).length;
    if (nimmt) { back(state, opfer, cards); state.nahm[opfer] += 1; ctx.emit({ type: 'sound', name: 'take' }); } else { state.weg.push(...cards); state.wehrte[opfer] = Math.max(state.wehrte[opfer], state.paare.length); ctx.emit({ type: 'sound', name: 'sweep' }); }
    const round = seats(state).map((k) => (ang + k) % n).filter((s) => s !== opfer); const first = state.o.auffuellen === 'folge' ? [...new Set(state.paare.map((p) => p.von))].filter((s) => s !== opfer) : [];
    for (const s of [...new Set([...first, ...round]), opfer]) {
      if (state.raus.includes(s)) continue; const got = []; while (state.stock.length && state.hands[s].length + got.length < state.voll) got.push(state.stock.shift());
      if (!got.length) continue; state.hands[s] = sorted(state, [...state.hands[s], ...got]); state.leer = state.leer.filter((x) => x !== s); if (got.includes(state.offen)) { state.known[state.offen] = s; state.offen = null; }
    }
    state.raus.push(...state.leer); for (const s of state.leer) ctx.emit({ type: 'say', sound: 'done', seat: s, text: { de: 'Ich bin raus!', en: 'I am out!' } }); state.leer = []; state.paare = [];
    const left = seats(state).filter((s) => state.hands[s].length); const sides = new Set(left.map((s) => (state.teams ? state.teams[s] : s)));
    if (sides.size < 2) { state.klappen = nimmt && left.includes(opfer) ? lowest : 0; end(state, left.length ? left[0] : null); return; }
    begin(state, !nimmt && state.hands[opfer].length ? opfer : after(state, opfer));
  }
  /** Schluss mitten im Angriff: Die anderen sind ihre letzten Karten losgeworden. */
  function finish(state) { state.klappen = state.paare.filter((p) => !p.d && wert(p.a) === state.niedrig).length; const holds = seats(state).find((s) => state.hands[s].length) ?? state.opfer; state.raus.push(...state.leer.filter((s) => s !== holds)); state.leer = []; end(state, holds); }
  function end(state, loser) {
    state.phase = 'ende'; state.darf = []; state.fragt = [];
    state.durak = loser ?? (state.o.gleich === 'verteidiger' ? state.raus.at(-1) : null);
  }

  /* ------------------------------------------------------------ Weiterschieben */
  /** Darf der Verteidiger weiterschieben, und an wen? extra: eine Karte mehr liegt dann auf dem Tisch. */
  function passTo(state, extra) {
    const { o, paare } = state; if (o.schieben === 'aus' || state.phase !== 'abwehr' || paare.some((p) => p.d || p.dazu) || joker(paare[0].a) || (o.erstnicht && state.zug === 1)) return null;
    const next = foe(state, state.opfer); return next != null && next !== state.opfer && state.hands[next].length >= paare.length + extra && paare.length + extra <= cap(state) ? next : null;
  }
  const passCards = (state) => (passTo(state, 1) == null ? [] : state.hands[state.opfer].filter((c) => wert(c) === wert(state.paare[0].a)));
  const showCard = (state) => (state.o.schieben !== 'zeigen' || passTo(state, 0) == null ? null : state.hands[state.opfer].find((c) => c === `${state.trumpf}${wert(state.paare[0].a)}.0` && !state.gezeigt.includes(c)) || null);
  function passOn(state) { const next = foe(state, state.opfer); state.ang = state.opfer; state.opfer = next; state.grenze = Math.min(cap(state), state.hands[next].length); }

  /** Kleinsten Trumpf gegen die offene Trumpfkarte tauschen? */
  const swapCard = (state, seat) => { const low = `${state.trumpf}${state.niedrig}.0`; return state.o.tausch && state.offen && state.offen !== low && state.hands[seat].includes(low) ? low : null; };
  /** Der Verteidiger kann gar nichts tun, außer aufzunehmen. */
  const stuck = (state) => !state.o.schummeln && !answers(state) && !passCards(state).length && !showCard(state) && !swapCard(state, state.opfer);
  const answers = (state) => state.hands[state.opfer].some((c) => open(state).some((i) => beats(state.o, state.trumpf, state.paare[i].a, c)));
  const turnOf = (state) => (state.phase === 'angriff' ? state.ang : state.phase === 'abwehr' ? state.opfer : state.phase === 'nachlegen' || state.phase === 'zugabe' ? state.darf : state.phase === 'pruefen' ? state.fragt : null);

  /* ------------------------------------------------------------- Texte */
  const s = (i) => `{s${i}}`;
  const many = (n, r) => ({ de: `${COUNT.de[n]} ${WORDS[r][n > 1 ? 1 : 0]}`.replace(/^eine (Bube|König|Ass)/, 'ein $1'), en: `${COUNT.en[n]} ${WORDS[r][n > 1 ? 3 : 2]}` });
  const up = (t) => ({ de: t.de[0].toUpperCase() + t.de.slice(1), en: t.en[0].toUpperCase() + t.en.slice(1) });

  function prompt(state, seat) {
    const { phase, ang, opfer, paare } = state; const me = seat === opfer; const n = table(state).length;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'bito') return me ? { de: 'Alles geschlagen. Die Karten kommen weg', en: 'All beaten. The cards go away' } : { de: `${s(opfer)} hat alles geschlagen`, en: `${s(opfer)} beat everything` };
    if (phase === 'nehmen') return me ? { de: `Du nimmst ${n === 1 ? 'die Karte' : `${n} Karten`} auf`, en: `You pick up ${n === 1 ? 'the card' : `${n} cards`}` } : { de: `${s(opfer)} nimmt ${n === 1 ? 'die Karte' : `${n} Karten`} auf`, en: `${s(opfer)} picks up ${n === 1 ? 'the card' : `${n} cards`}` };
    if (phase === 'pruefen') return state.fragt.includes(seat) ? { de: `Hat ${s(opfer)} ehrlich geschlagen?`, en: `Did ${s(opfer)} beat everything honestly?` } : { de: 'Die anderen sehen sich die Karten an', en: 'The others are checking the cards' };
    if (phase === 'angriff') return seat === ang ? { de: `Du greifst ${s(opfer)} an: Leg eine Karte`, en: `You attack ${s(opfer)}: play a card` } : me ? { de: `${s(ang)} greift dich an`, en: `${s(ang)} is attacking you` } : { de: `${s(ang)} greift ${s(opfer)} an`, en: `${s(ang)} is attacking ${s(opfer)}` };
    if (phase === 'abwehr') {
      if (!me) return { de: `${s(opfer)} muss sich wehren`, en: `${s(opfer)} has to defend` };
      const list = open(state); const can = answers(state); const push = passCards(state).length || showCard(state);
      if (stuck(state)) return { de: 'Dagegen hast du nichts. Du nimmst auf', en: 'You cannot beat that. You pick up' };
      const what = list.length === 1 ? { de: `Schlag ${den(paare[list[0]].a).de}`, en: `Beat ${den(paare[list[0]].a).en}` } : { de: `Schlag ${list.length === 2 ? 'beide' : `alle ${list.length}`} Karten`, en: `Beat ${list.length === 2 ? 'both' : `all ${list.length}`} cards` };
      return push ? { de: `${can ? `${what.de}, schieb` : 'Schieb'} weiter oder nimm auf`, en: `${can ? `${what.en}, pass` : 'Pass'} the attack on or pick up` } : { de: `${what.de} oder nimm auf`, en: `${what.en} or pick up` };
    }
    const mine = state.darf.includes(seat); const who = state.darf.length === 1 ? state.darf[0] : null;
    if (phase === 'zugabe') return mine ? { de: `${s(opfer)} nimmt auf. Gib noch etwas mit oder tipp auf Fertig`, en: `${s(opfer)} picks up. Add more cards or tap Done` } : me ? { de: 'Du nimmst auf. Die anderen dürfen noch etwas mitgeben', en: 'You pick up. The others may still add cards' } : { de: `${s(opfer)} nimmt auf`, en: `${s(opfer)} is picking up` };
    if (mine) return { de: 'Leg nach oder tipp auf Fertig', en: 'Add a card or tap Done' };
    return who == null ? { de: 'Die anderen dürfen nachlegen', en: 'The others may add cards' } : { de: `${s(who)} darf nachlegen`, en: `${s(who)} may add cards` };
  }

  function tip(state, seat) {
    const { phase, o } = state; const t = turnOf(state); if (!(Array.isArray(t) ? t.includes(seat) : t === seat)) return null; const dry = !state.stock.length;
    if (phase === 'angriff') return dry ? { de: 'Der Stapel ist leer. Jetzt zählt nur noch, die Hand leer zu bekommen.', en: 'The stock is empty. Now it is all about emptying your hand.' } : { de: 'Fang niedrig an. Trümpfe und Asse hebst du dir für später auf.', en: 'Start low. Save your trumps and aces for later.' };
    if (phase === 'abwehr') {
      if (passCards(state).length) return { de: 'Mit einer Karte vom selben Wert schiebst du den Angriff an den Nächsten weiter.', en: 'A card of the same rank passes the attack on to the next player.' };
      if (!answers(state)) return null;
      return dry ? { de: 'Der Stapel ist leer. Wer jetzt aufnimmt, wird die Karten schwer wieder los.', en: 'The stock is empty. Cards you pick up now are hard to get rid of.' } : { de: 'Höhere Karte derselben Farbe oder ein Trumpf. Nimm die billigste, die reicht.', en: 'A higher card of the same suit, or a trump. Use the cheapest one that works.' };
    }
    if (phase === 'nachlegen') return { de: 'Erlaubt sind Werte, die schon auf dem Tisch liegen. Gute Karten darfst du behalten.', en: 'You may add ranks that are already on the table. You are free to keep good cards.' };
    if (phase === 'zugabe') return dry ? { de: 'Alles, was du mitgibst, bist du los.', en: 'Whatever you add is off your hands.' } : { de: 'Gib Niedriges mit, du ziehst dafür neue Karten. Trümpfe behältst du besser.', en: 'Add low cards, you will draw new ones. Trumps are better kept.' };
    if (phase === 'pruefen' && o.schummeln) return { de: 'Liegt über jeder Karte wirklich eine höhere derselben Farbe oder ein Trumpf?', en: 'Is there really a higher card of the same suit or a trump on every card?' };
    return null;
  }

  /** Warum eine Handkarte gerade nicht geht. */
  function why(state, seat) {
    const out = {}; const { phase, trumpf, paare } = state;
    if (phase === 'abwehr' && seat === state.opfer) {
      const list = open(state); const a = list.length === 1 ? paare[list[0]].a : null;
      for (const c of state.hands[seat]) out[c] = !a ? { de: 'Damit schlägst du keine der offenen Karten', en: 'That beats none of the open cards' } : joker(a) ? { de: 'Gegen einen Joker hilft das nicht', en: 'That does not help against a joker' } : c[0] === a[0] ? { de: 'Die ist zu niedrig', en: 'That one is too low' } : state.o.pik && a[0] === 'S' ? { de: 'Pik schlägst du hier nur mit Pik', en: 'Here only spades beat spades' } : a[0] === trumpf ? { de: 'Einen Trumpf schlägt nur ein höherer Trumpf', en: 'Only a higher trump beats a trump' } : { de: 'Falsche Farbe und kein Trumpf', en: 'Wrong suit and not a trump' };
    } else if (phase === 'nachlegen' || phase === 'zugabe') for (const c of state.hands[seat]) out[c] = joker(c) ? { de: 'Joker darfst du nicht nachlegen', en: 'Jokers cannot be added' } : { de: 'Dieser Wert liegt noch nicht auf dem Tisch', en: 'That rank is not on the table yet' };
    return out;
  }

  return {
    /* Für ai.js: die KI rechnet mit denselben Regeln. */
    beats, joker, ORDER, throwers, cap,

    setup(ctx) {
      const n = ctx.players; const o = { ...ctx.options }; const ranks = [...ORDER.slice(13 - o.blatt / 4)];
      const deck = kit.shuffle(kit.buildDeck({ ranks, jokers: o.joker === 'ohne' ? 0 : 2 }), ctx.rng); const voll = Math.min(o.hand, Math.floor(deck.length / n)); const fest = o.trumpf === 'karo';
      if (!fest) { let k = deck.length - 1; while (joker(deck[k]) || (o.keinass && deck[k][1] === 'A')) k -= 1; [deck[k], deck[deck.length - 1]] = [deck[deck.length - 1], deck[k]]; }   // Joker (und auf Wunsch Asse) bestimmen keinen Trumpf
      const up1 = deck.at(-1); const hands = Array.from({ length: n }, () => []); deck.slice(0, n * voll).forEach((c, i) => hands[(ctx.dealer + 1 + i) % n].push(c)); const stock = deck.slice(n * voll);
      const teams = o.teams === 'aus' || (n !== 4 && n !== 6) ? null : hands.map((_, i) => (o.teams === 'dreier' || n === 4 ? i % 2 : i % 3));
      const state = {
        phase: 'angriff', o, hands, stock, trumpf: fest ? 'D' : up1[0], offen: fest || !stock.length ? null : up1, niedrig: ranks[0], voll, weg: [], teams, zug: 0, ang: 0, opfer: 1, paare: [], grenze: 6, darf: [], fragt: [], fertig: [], gesperrt: [], gezeigt: [],
        nimmt: false, geprueft: false, leer: [], raus: [], known: {}, mogel: hands.map(() => false), nahm: hands.map(() => 0), wehrte: hands.map(() => 0), klappen: 0, durak: null, goal: ctx.goal || 0, totals: ctx.totals.slice(),
      };
      state.hands = hands.map((h) => sorted(state, h)); ctx.emit({ type: 'deal' });
      if (!fest && !stock.length) state.known[up1] = hands.findIndex((h) => h.includes(up1));   // die letzte Karte wurde offen gegeben
      const old = ctx.carry?.durak; let first = null;
      if (old != null && o.anfang === 'auf') first = (old - 1 + n) % n; else if (old != null && o.anfang === 'nach') first = (old + 1) % n;
      if (first == null) {
        const low = ranks.map((r) => `${state.trumpf}${r}.0`).find((c) => hands.some((h) => h.includes(c)));
        if (low) { first = hands.findIndex((h) => h.includes(low)); state.known[low] = first; ctx.emit({ type: 'say', seat: first, text: { de: `Trumpf-${WORDS[low[1]][0]}, ich beginne`, en: `Trump ${WORDS[low[1]][2]}, I start` } }); } else first = (ctx.dealer + 1) % n;
      }
      begin(state, first); return state;
    },

    turn: turnOf,

    auto(state) {
      if (state.phase === 'bito') return { id: 'weg', delay: 1200 };
      if (state.phase === 'nehmen') return { id: 'auf', delay: 1400 };
      if (state.phase === 'abwehr' && stuck(state)) return { id: 'nimm', delay: 1500 };   // wer nichts hat, muss nicht drücken
      return null;
    },

    legal(state, seat) {
      const { phase, o, paare, trumpf } = state; const t = turnOf(state); if (t == null || !(Array.isArray(t) ? t.includes(seat) : t === seat)) return [];
      const hand = state.hands[seat]; const list = []; const name = (c) => cardName(c); const cheat = !!o.schummeln && state.mogel[seat];
      const toggle = () => { if (o.schummeln && !(phase === 'nachlegen' && state.fertig[seat] != null)) list.push({ id: 'mogel', label: { de: 'Schummeln', en: 'Cheat' }, selected: cheat, quiet: true }); };
      const swap = () => { const low = swapCard(state, seat); if (low) list.push({ id: 'tausch', label: { de: `${name(low).de} gegen ${name(state.offen).de}`, en: `Swap ${den(low).en} for ${den(state.offen).en}` }, tone: 'green', quiet: true, pace: 0.8 }); };
      if (phase === 'angriff') {
        for (const card of hand) {
          const same = joker(card) || !o.mehrfach ? [card] : [card, ...hand.filter((c) => c !== card && wert(c) === wert(card))]; const most = Math.min(same.length, state.grenze);
          for (let n = 1; n <= most; n++) list.push(most === 1 ? { id: `an:${card}`, card } : { id: n > 1 ? `an:${card}:${n}` : `an:${card}`, card, cards: same.slice(0, n), label: up(many(n, wert(card))), tone: n > 1 ? 'blue' : 'gold', hidden: true });
        }
        swap(); return list;
      }
      if (phase === 'abwehr') {
        const at = open(state); const push = passCards(state); const shown = showCard(state);
        for (const card of hand) {
          const hit = at.filter((i) => beats(o, trumpf, paare[i].a, card)); const wrong = cheat ? at.filter((i) => !hit.includes(i)) : []; const more = hit.length + wrong.length > 1 || push.includes(card) || shown === card;
          for (const i of [...hit, ...wrong]) list.push({ id: `ab:${card}:${i}`, card, ...(more ? { label: hit.includes(i) ? { de: `Schlag ${den(paare[i].a).de}`, en: `Beat ${den(paare[i].a).en}` } : { de: `Schummeln gegen ${den(paare[i].a).de}`, en: `Cheat against ${den(paare[i].a).en}` }, hidden: true, tone: hit.includes(i) ? 'gold' : 'red' } : wrong.length ? { tone: 'red' } : {}), drop: { card, zone: `paare.${i}` } });
          if (push.includes(card)) list.push({ id: `schieb:${card}`, card, label: { de: 'Weiterschieben', en: 'Pass it on' }, hidden: true, tone: 'blue' });
          if (shown === card) list.push({ id: `zeig:${card}`, card, label: { de: `${name(card).de} nur zeigen`, en: `Just show ${den(card).en}` }, tone: 'blue' });
        }
        list.push({ id: 'nimm', label: { de: 'Aufnehmen', en: 'Pick up' }, tone: 'red' });
        if (o.schummeln && at.some((i) => paare[i].dazu)) list.push({ id: 'ruf', label: { de: 'Geschummelt!', en: 'Cheat!' }, tone: 'red', quiet: true });
        toggle(); swap(); return list;
      }
      if (phase === 'pruefen') return [{ id: 'gut', label: { de: 'Alles in Ordnung', en: 'All fine' }, tone: 'gold', pace: 0.6 }, { id: 'ruf', label: { de: 'Geschummelt!', en: 'Cheat!' }, tone: 'red' }];
      const real = addable(state, seat); for (const card of hand) if (real.includes(card) || (cheat && phase === 'nachlegen' && !joker(card))) list.push({ id: `dazu:${card}`, card, ...(real.includes(card) ? {} : { tone: 'red' }) });
      list.push({ id: 'fertig', label: { de: 'Fertig', en: 'Done' }, tone: 'gold', pace: 0.7 }); if (phase === 'nachlegen') { toggle(); swap(); } return list;
    },

    apply(state, seat, id, ctx) {
      const [verb, card, k] = id.split(':'); const { opfer } = state;
      if (verb === 'weg' || verb === 'auf') { state.geprueft = false; wrap(state, ctx); }
      else if (verb === 'mogel') state.mogel[seat] = !state.mogel[seat];
      else if (verb === 'tausch') {
        const low = swapCard(state, seat); const high = state.offen; state.hands[seat] = sorted(state, [...state.hands[seat].filter((c) => c !== low), high]); delete state.known[low]; state.known[high] = seat; state.stock[state.stock.length - 1] = low; state.offen = low;
        ctx.emit({ type: 'say', sound: 'swap', seat, text: { de: 'Ich tausche den Trumpf', en: 'I swap the trump' } });
      } else if (verb === 'an') {
        const same = [card, ...state.hands[seat].filter((c) => c !== card && wert(c) === wert(card))].slice(0, +k || 1); for (const c of same) { leave(state, seat, c); state.paare.push({ a: c, d: null, von: seat }); } settle(state);
      } else if (verb === 'ab') {
        const p = state.paare[+k]; leave(state, opfer, card); p.d = card; state.mogel[opfer] = false; settle(state);
      } else if (verb === 'schieb') { leave(state, opfer, card); state.paare.push({ a: card, d: null, von: opfer }); passOn(state); ctx.emit({ type: 'say', sound: 'slide', seat, text: { de: 'Weiter!', en: 'Pass it on!' } }); settle(state); }
      else if (verb === 'zeig') { state.known[card] = opfer; state.gezeigt.push(card); passOn(state); ctx.emit({ type: 'say', sound: 'slide', seat, text: { de: `Trumpf-${WORDS[wert(card)][0]}, weiter!`, en: `Trump ${WORDS[wert(card)][2]}, pass!` } }); settle(state); }
      else if (verb === 'nimm') { ctx.emit({ type: 'say', sound: 'pass', seat: opfer, text: { de: 'Ich nehme auf', en: 'I pick up' } }); state.mogel[opfer] = false; take(state); }
      else if (verb === 'dazu') {
        const fair = addable(state, seat).includes(card); leave(state, seat, card); state.paare.push({ a: card, d: null, von: seat, dazu: true, ...(fair ? {} : { falsch: true }) }); state.mogel[seat] = false; if (state.fertig[seat] == null) state.fertig[seat] = ''; settle(state);
      } else if (verb === 'fertig') { state.mogel[seat] = false; state.fertig[seat] = `${state.fertig[seat] || ''}${[...new Set(table(state).map(wert))].join('')}`; settle(state); }
      else if (verb === 'gut') { state.fragt = state.fragt.filter((x) => x !== seat); if (!state.fragt.length) state.phase = 'bito'; }
      else if (verb === 'ruf') accuse(state, seat, ctx);
    },

    explain(state, seat, id) {
      const [verb, card] = id.split(':'); const dry = !state.stock.length; const trump = card && (joker(card) || card[0] === state.trumpf); const last = state.hands[seat].length === 1;
      if (verb === 'nimm') return dry ? { de: 'abwehren wäre hier noch teurer', en: 'beating it would cost you even more' } : { de: 'deine guten Karten sind später mehr wert', en: 'your good cards are worth more later' };
      if (verb === 'fertig') return state.phase === 'zugabe' ? { de: 'die übrigen Karten brauchst du noch', en: 'you still need the rest' } : { de: 'was du noch hast, ist zum Nachlegen zu schade', en: 'your other cards are too good to add' };
      if (verb === 'tausch') return { de: 'ein höherer Trumpf für den kleinsten', en: 'a higher trump for the lowest one' };
      if (verb === 'schieb' || verb === 'zeig') return { de: 'dann muss sich der Nächste wehren', en: 'then the next player has to defend' };
      if (verb === 'gut') return { de: 'jede Karte ist richtig geschlagen', en: 'every card was beaten properly' };
      if (verb === 'ruf') return { de: 'da passt eine Karte nicht', en: 'one of those cards does not fit' };
      if (verb === 'mogel') return { de: 'so werden auch falsche Karten wählbar', en: 'this lets you pick wrong cards too' };
      if (last && dry) return { de: 'damit ist deine Hand leer', en: 'that empties your hand' };
      if (verb === 'ab') return table(state).some((c) => wert(c) === wert(card)) ? { de: 'damit kommt kein neuer Wert auf den Tisch', en: 'it brings no new rank to the table' } : trump ? { de: 'der kleinste Trumpf, der reicht', en: 'the lowest trump that will do' } : { de: 'das ist gerade hoch genug', en: 'that is just high enough' };
      if (verb === 'an') return trump ? { de: 'gegen einen Trumpf hat kaum noch jemand etwas', en: 'hardly anybody can beat a trump now' } : state.hands[seat].filter((c) => wert(c) === wert(card)).length > 1 ? { de: 'dazu kannst du gleich noch etwas nachlegen', en: 'you can add another one of that rank' } : { de: 'niedrig und leicht zu entbehren', en: 'low and easy to spare' };
      return dry ? { de: 'je weniger Karten du hast, desto besser', en: 'the fewer cards you hold, the better' } : trump ? { de: 'so gerät der Verteidiger unter Druck', en: 'this puts the defender under pressure' } : { de: 'die wirst du so gut los', en: 'a good chance to get rid of it' };
    },

    view(state, seat) {
      const { phase, hands, stock, paare, ang, opfer, raus, teams } = state; const over = phase === 'ende'; const n = hands.length;
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.map((c) => show(c)) : over ? h.map((c) => show(c)) : hide(h.length, `h${i}-`) }));
      zones.push({ id: 'stapel', kind: 'stack', count: stock.length, label: stock.length ? { de: 'Stapel', en: 'Stock' } : undefined, cards: !stock.length ? [] : state.offen ? [show(state.offen, { turned: true }), ...(stock.length > 1 ? hide(1, 'stapel') : [])] : hide(1, 'stapel') });
      zones.push({ id: 'paare', kind: 'pairs', keep: true, cards: paare.flatMap((p, i) => [show(p.a, { slot: i, by: p.von }), ...(p.d ? [show(p.d, { slot: i, by: opfer })] : [])]) });
      const table1 = !!paare.length || phase === 'angriff'; const list = hands.map((h, i) => {
        const badges = []; const place = raus.indexOf(i);
        if (over && state.durak != null && friends(state, i, state.durak)) badges.push({ text: { de: 'Durak', en: 'Durak' }, tone: 'red' });
        else if (place >= 0) badges.push({ text: { de: 'raus', en: 'out' }, tone: 'green' });
        else if (!over && table1 && i === opfer) badges.push({ text: state.nimmt ? { de: 'nimmt auf', en: 'picks up' } : { de: 'Abwehr', en: 'Defends' }, tone: 'red' });
        else if (!over && table1 && i === ang) badges.push({ text: { de: 'Angriff', en: 'Attacks' }, tone: 'blue' });
        if (teams && seat >= 0 && i !== seat && teams[i] === teams[seat]) badges.push({ text: { de: 'Partner', en: 'Partner' }, tone: 'gold' }); else if (teams && Math.max(...teams) > 1) badges.push({ text: { de: `Paar ${teams[i] + 1}`, en: `Pair ${teams[i] + 1}` }, tone: 'muted' });
        return { cards: h.length, badges };
      });
      const facts = [{ label: { de: 'Trumpf', en: 'Trumps' }, value: kit.SUIT_NAMES[state.trumpf], icon: state.trumpf }];
      if (!over && phase !== 'angriff') facts.push({ label: { de: 'Angriffskarten', en: 'Attacking cards' }, value: { de: `${paare.length} von ${state.grenze}`, en: `${paare.length} of ${state.grenze}` } });
      if (over && state.klappen && state.o.klappen) facts.push({ label: { de: 'Schulterklappen', en: 'Epaulettes' }, value: String(state.klappen) });
      const reasons = seat >= 0 ? why(state, seat) : {}; const busy = seat >= 0 && n > 2 && state.o.nachlegen !== 'alle' && !over && hands[seat].length && seat !== ang && seat !== opfer && !state.darf.includes(seat) && !state.fragt.includes(seat);
      return { phase, prompt: prompt(state, seat), tip: tip(state, seat), dealer: null, idle: seat >= 0 && raus.includes(seat) && !over ? true : busy ? 'turn' : false, counts: true, seats: list, zones, facts, ...(Object.keys(reasons).length ? { why: reasons } : {}) };
    },

    /** Der Durak bekommt einen Strich, mit Schulterklappen mehr. Nach Plätzen zählt jeder Rang einen Strich mehr. */
    result(state) {
      if (state.phase !== 'ende') return null;
      const { hands, durak, raus, o, teams } = state; const n = hands.length; const lost = hands.map((_, i) => durak != null && friends(state, i, durak)); const extra = o.klappen && durak != null ? state.klappen : 0;
      const order = [...raus.filter((i) => !lost[i]), ...hands.map((_, i) => i).filter((i) => lost[i])]; const ranked = o.wertung === 'platz' && !teams && durak != null;
      const points = hands.map((_, i) => 0 - (lost[i] ? (ranked ? n - 1 : 1) + extra : ranked ? order.indexOf(i) : 0));
      const names = (list) => ({ de: list.map(s).join(' und '), en: list.map(s).join(' and ') }); const losers = order.filter((i) => lost[i]); const low = up({ de: WORDS[state.niedrig][1], en: WORDS[state.niedrig][3] });
      const lines = order.map((i, k) => ({ label: { de: `{s${i}}`, en: `{s${i}}` }, value: lost[i] ? { de: 'Durak', en: 'Durak' } : { de: `als ${k + 1}. fertig`, en: `out, no. ${k + 1}` } }));
      if (extra) lines.push({ label: { de: `Schulterklappen: letzter Angriff mit ${extra === 1 ? `einer ${WORDS[state.niedrig][0]}` : `${COUNT.de[extra]} ${low.de}`}`, en: `Epaulettes: final attack with ${COUNT.en[extra]} ${WORDS[state.niedrig][extra === 1 ? 2 : 3]}` }, value: `+${extra}` });
      const feats = hands.map((_, i) => (lost[i] ? [] : [state.nahm[i] === 0 && durak != null && 'sauber']).concat([state.wehrte[i] >= 3 && 'mauer', state.wehrte[i] >= 6 && 'festung', durak != null && raus[0] === i && !lost[i] && 'erster', durak != null && !lost[i] && hands[durak].length >= 12 && 'haufen']).filter(Boolean));
      const totals = state.totals.map((t, i) => t + points[i]); const done = state.goal && Math.min(...totals) <= -state.goal;
      return {
        points, winners: durak == null ? [] : hands.map((_, i) => i).filter((i) => !lost[i]), ...(feats.some((f) => f.length) ? { feats } : {}), carry: { durak }, ...(durak != null ? { nextDealer: durak } : {}), ...(done ? { matchOver: true } : {}),
        heads: hands.map((_, i) => (durak == null ? { de: 'Unentschieden', en: 'A draw' } : lost[i] ? (teams ? { de: 'Ihr seid die Duraks', en: 'Your team is the durak' } : { de: 'Du bist der Durak', en: 'You are the durak' }) : teams ? { de: 'Ihr seid raus!', en: 'Your team is out!' } : { de: 'Du bist raus!', en: 'You are out!' })),
        title: durak == null ? { de: 'Niemand ist der Durak', en: 'Nobody is the durak' } : { de: `Durak: ${names(losers).de}`, en: `Durak: ${names(losers).en}` },
        lines, notes: durak == null ? [{ de: 'Die letzten Karten gingen im selben Angriff weg.', en: 'The last cards went in the same attack.' }] : [],
      };
    },

    /** Unbekannte Karten neu verteilen. Was offen aufgenommen, gezeigt oder getauscht wurde, bleibt bei seinem Besitzer. */
    determinize(state, seat, rng) {
      const d = kit.clone(state); const keep = d.hands.map((h, i) => (i === seat ? h : h.filter((c) => d.known[c] === i))); const tail = d.offen ? 1 : 0;
      const pool = kit.shuffle([...d.hands.flatMap((h, i) => h.filter((c) => !keep[i].includes(c))), ...d.stock.slice(0, d.stock.length - tail)], rng);
      d.hands = d.hands.map((h, i) => (i === seat ? h : sorted(d, [...keep[i], ...pool.splice(0, h.length - keep[i].length)]))); d.stock = [...pool, ...(tail ? [d.offen] : [])]; d.mogel = d.mogel.map((m, i) => i === seat && m);
      return d;
    },
  };

  /** „Geschummelt!“: Der Verteidiger zeigt auf eine Angriffskarte, die anderen auf seine Abwehr. */
  function accuse(state, seat, ctx) {
    const { paare, opfer } = state; const say = (who, de, en, sound) => ctx.emit({ type: 'say', seat: who, sound, text: { de, en } });
    if (seat === opfer) {
      const i = paare.findIndex((p) => !p.d && p.dazu && p.falsch);
      if (i < 0) { say(opfer, 'Geschummelt! Doch nicht', 'Cheat! Oh, it was fine', 'truth'); take(state); return; }
      const [p] = paare.splice(i, 1); back(state, p.von, [p.a]); state.gesperrt.push(p.von); say(opfer, 'Erwischt!', 'Caught you!', 'lie'); settle(state); return;
    }
    state.fragt = []; state.geprueft = true;
    if (paare.some((p) => p.d && !beats(state.o, state.trumpf, p.a, p.d))) { say(seat, 'Erwischt!', 'Caught you!', 'lie'); state.nimmt = true; state.phase = 'nehmen'; return; }
    // Falscher Alarm: Wer ruft, nimmt die niedrigste Karte vom Tisch auf die Hand.
    const low = table(state).sort((a, b) => strong(state, a) - strong(state, b))[0]; const p = paare.find((x) => x.a === low || x.d === low); if (p.a === low) p.a = p.d; p.d = null; back(state, seat, [low]); say(seat, 'Falscher Alarm', 'False alarm', 'truth'); state.phase = 'bito';
  }
};
