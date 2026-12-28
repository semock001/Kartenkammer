/*
 * Pikett (Piquet) zu zweit: tauschen, ansagen, stechen.
 *
 * state.phase:  blanche   → wer kein Bild hat, sagt Carte blanche an oder verschweigt es
 *               tauschen  → state.turn sucht Karten aus und tauscht sie gegen den Talon, erst Vorhand, dann der Geber
 *               melden    → state.turn entscheidet, ob er etwas verschweigt (nur mit der Hausregel, sonst entfällt das)
 *               ansagen   → das Gespräch läuft von selbst, ein Satz je Schritt (automatisch, state.rede)
 *               spiel     → state.turn legt eine Karte
 *               stich     → der Stich wird eingesammelt (automatisch)
 *               ende
 *
 * vorhand spielt aus, dealer ist der Geber. Erst nennt Vorhand Punkt, Folge und Satz, und der Geber antwortet.
 * Dann spielt Vorhand aus, und der Geber zählt, was bei ihm besser war. Danach geht es mit den Stichen weiter.
 *
 * state.wort[art] ist, was beide gehört haben: e (Angabe von Vorhand), antwort (gut, nicht, gleich, keine), wer (zählt).
 * state.blatt[sitz] sind die zwölf Karten nach dem Tausch, state.bekannt[sitz] kennt auch der andere davon.
 * state.still[sitz] sind verschwiegene Ansagen. Sie bleiben bis zur Abrechnung geheim.
 */
export default (kit) => {
  const { rank, suit, show, hide, clone } = kit; const both = (de, en) => ({ de, en }); const s_ = (i) => `{s${i}}`;
  const RANKS = '789TJQKA'; const SUITS = 'CSHD'; const height = (c) => RANKS.indexOf(rank(c)); const ORDER = 'CHSD';           // Rot und Schwarz wechseln sich ab
  const EYES = [7, 8, 9, 10, 10, 10, 10, 11]; const eyes = (c) => EYES[height(c)];
  const sorted = (hand) => hand.slice().sort((a, b) => ORDER.indexOf(suit(a)) - ORDER.indexOf(suit(b)) || height(a) - height(b));
  const isCourt = (c) => 'JQK'.includes(rank(c)); const ARTEN = ['punkt', 'folge', 'satz']; const RANG = { blanche: 0, punkt: 1, folge: 2, satz: 3, rouge: 4 };
  const SUIT = { C: both('Kreuz', 'clubs'), S: both('Pik', 'spades'), H: both('Herz', 'hearts'), D: both('Karo', 'diamonds') };
  const RANK = { 7: both('Sieben', 'seven'), 8: both('Acht', 'eight'), 9: both('Neun', 'nine'), T: both('Zehn', 'ten'), J: both('Bube', 'jack'), Q: both('Dame', 'queen'), K: both('König', 'king'), A: both('Ass', 'ace') };
  const MANY = { T: both('Zehnen', 'tens'), J: both('Buben', 'jacks'), Q: both('Damen', 'queens'), K: both('Könige', 'kings'), A: both('Asse', 'aces') };
  const UPTO = { 9: both('bis zur Neun', 'up to the nine'), T: both('bis zur Zehn', 'up to the ten'), J: both('bis zum Buben', 'up to the jack'), Q: both('bis zur Dame', 'up to the queen'), K: both('bis zum König', 'up to the king'), A: both('bis zum Ass', 'up to the ace') };
  const Cap = (t) => (typeof t === 'string' ? t[0].toUpperCase() + t.slice(1) : both(Cap(t.de), Cap(t.en)));
  const pkt = (n) => both(n === 1 ? '1 Punkt' : `${n} Punkte`, n === 1 ? '1 point' : `${n} points`);

  /* Zahlen in Worten, denn beim Ansagen spricht man sie aus */
  const ONE = { de: ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'], en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'] };
  const TEN = { de: ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig'], en: ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'] };
  const word = (n) => { if (n < 20) return both(ONE.de[n], ONE.en[n]); const a = n % 10; const b = (n / 10) | 0; return both(a ? `${a === 1 ? 'ein' : ONE.de[a]}und${TEN.de[b]}` : TEN.de[b], a ? `${TEN.en[b]}-${ONE.en[a]}` : TEN.en[b]); };

  /* ------------------------------------------------------------ Punkt, Folge, Satz */
  /** Der Punkt: die längste Farbe, bei gleicher Länge die mit mehr Augen. Mit der alten Zählung ist er ein Zehntel der Augen wert. */
  function pointOf(hand, rules) {
    let best = null;
    for (const s of SUITS) {
      const cards = hand.filter((c) => suit(c) === s).sort((a, b) => height(b) - height(a)); if (!cards.length) continue; const n = cards.length; const augen = kit.sum(cards, eyes); const key = n * 100 + augen;
      if (!best || key > best.key) best = { art: 'punkt', id: 'punkt', key, suit: s, n, augen, cards, wert: rules.punkt === 'karten' ? n : Math.floor((augen + 5) / 10) };
    }
    return best;
  }
  /** Alle Folgen ab drei Karten, die beste zuerst. Ab fünf Karten gibt es zehn Punkte extra. */
  function runsOf(hand) {
    const out = [];
    for (const s of SUITS) {
      const has = new Set(hand.filter((c) => suit(c) === s).map(height));
      for (let top = 7; top >= 0; top--) { if (!has.has(top) || has.has(top + 1)) continue; let n = 1; while (has.has(top - n)) n += 1; if (n > 2) out.push({ art: 'folge', id: `folge:${s}${RANKS[top]}`, key: n * 10 + top, suit: s, n, top, cards: Array.from({ length: n }, (_, i) => hand.find((c) => suit(c) === s && height(c) === top - i)), wert: n < 5 ? n : n + 10 }); }
    }
    return out.sort((a, b) => b.key - a.key);
  }
  /** Drei oder vier gleiche ab der Zehn, die besten zuerst. Vier schlagen immer drei. */
  function setsOf(hand) {
    const out = []; for (const r of 'AKQJT') { const cards = hand.filter((c) => rank(c) === r); if (cards.length > 2) out.push({ art: 'satz', id: `satz:${r}`, key: cards.length * 10 + RANKS.indexOf(r), r, n: cards.length, cards, wert: cards.length === 4 ? 14 : 3 }); }
    return out.sort((a, b) => b.key - a.key);
  }
  const all = (hand, rules) => [pointOf(hand, rules), ...runsOf(hand), ...setsOf(hand)].filter(Boolean);
  /** Was seat in dieser Sparte ansagt: alles, was er nicht verschweigt. */
  const holds = (state, seat, art) => all(state.blatt[seat], state.rules).filter((x) => x.art === art && !state.still[seat].includes(x.id));

  /* ------------------------------------------------------------ Punkte */
  const elder = (state) => 1 - state.dealer;
  const factor = (state) => (state.partie === 'club' && (state.nr === 1 || state.nr === 4) ? 2 : 1);
  function score(state, seat, art, p, what) { if (!p) return; state.zurueck[seat] = state.stand[seat]; state.stand[seat] += p; if (art === 'spiel') state.spiel[seat] += p; else state.posten.push({ seat, art, p, ...(what || {}) }); }
  const inOrder = (state) => state.posten.filter((x) => x.art in RANG).sort((a, b) => RANG[a.art] - RANG[b.art]);

  /**
   * Hat seat mit Ansagen 30 erreicht, bevor der andere etwas zählt? Es gilt die Reihenfolge Carte blanche, Punkt, Folge, Satz.
   * null heißt: noch offen, weil der andere in einer früheren Sparte vielleicht noch etwas zählt.
   */
  function sweep(state, seat, final) {
    let sum = 0; const o = 1 - seat;
    for (const art of Object.keys(RANG)) {
      for (const x of inOrder(state).filter((y) => y.art === art)) if (x.seat === o) return false; else sum += x.p;
      const w = state.wort[art]; if (w && !final) { if (w.wer === o) return false; if (sum < 30 && w.antwort === 'keine') return null; }
      if (sum >= 30) return true;
    }
    return false;
  }
  function repique(state, seat, final, ctx) {
    if (state.rules.boni === 'ohne' || state.gross[seat]) return; if (sweep(state, seat, final) !== true) return;
    state.gross[seat] = 'repique'; score(state, seat, 'repique', 60); ctx.emit({ type: 'bonus', seat, text: 'Repique!', value: 60, big: true });
  }
  /** Pique: 30 mit Ansagen und Ausspielen, solange der andere noch gar nichts hat. */
  function pique(state, ctx) {
    if (state.rules.boni !== 'beide' || !state.fertig) return;
    for (const seat of [0, 1]) if (!state.gross[seat] && state.stand[seat] >= 30 && !state.stand[1 - seat]) { state.gross[seat] = 'pique'; score(state, seat, 'pique', 30); ctx.emit({ type: 'bonus', seat, text: 'Pique!', value: 30, big: true }); }
  }
  /** Piquet au cent: Wer das Ziel erreicht, gewinnt sofort. Während der Ansagen entscheidet deren feste Reihenfolge. */
  function reached(state, ordered) {
    if (!state.ziel || !state.fertig) return false; const sum = state.sum.slice(); const done = (seat) => { state.am = seat; state.phase = 'ende'; state.turn = null; return true; };
    if (ordered) for (const x of [...inOrder(state), ...state.posten.filter((y) => !(y.art in RANG))]) { sum[x.seat] += x.p; if (sum[x.seat] >= state.ziel) return done(x.seat); }
    const at = state.stand.map((n, i) => state.sum[i] + n); const who = [state.turn, elder(state), state.dealer].find((i) => i != null && at[i] >= state.ziel); return who == null ? false : done(who);
  }

  /* ------------------------------------------------------------ Tauschen */
  const most = (state, seat) => (seat === elder(state) ? Math.min(5, state.talon.length) : state.talon.length);
  const least = (state, seat) => (seat === elder(state) || state.rules.geber ? 1 : 0);
  function toExchange(state, seat) {
    const free = state.rules.blanche && !state.hands[seat].some(isCourt); state.wahl = []; state.phase = free ? 'blanche' : 'tauschen'; state.turn = free && !state.rules.verschweigen ? null : seat; state.dran = seat;
  }
  function exchange(state, seat, ctx) {
    const away = state.wahl; const n = away.length; const o = 1 - seat; state.wahl = []; state.weg[seat] = away; state.tausch[seat] = n;
    const got = state.talon.splice(0, n); state.neu[seat] = got; state.hands[seat] = sorted([...state.hands[seat].filter((c) => !away.includes(c)), ...got]);
    state.bekannt[seat].push(...got.filter((c) => c === state.karte || state.gesehen[o].includes(c)));                              // diese Karten hat der andere vorher schon gesehen
    ctx.emit({ type: 'say', seat, sound: n ? 'swap' : 'pass', text: n === 1 ? both('Eine Karte', 'One card') : n ? both(`${Cap(word(n).de)} Karten`, `${Cap(word(n).en)} cards`) : both('Ich behalte alles', 'I keep them all') });
    if (seat === elder(state)) { if (state.rules.vorhandsieht && n < 5) state.gesehen[seat] = state.talon.slice(0, 5 - n); toExchange(state, state.dealer); return; }
    if (state.rules.liegen !== 'keiner') state.gesehen[seat] = state.talon.slice();
    state.blatt = state.hands.map((h) => h.slice()); state.phase = 'ansagen'; state.turn = null; state.rede = { seat: elder(state), akt: 0, s: 'sagen' }; ready(state);
  }

  /* ------------------------------------------------------------ Das Gespräch */
  const NONE = { punkt: both('Kein Punkt', 'No point'), folge: both('Keine Folge', 'No sequence'), satz: both('Kein Satz', 'No set') };
  const NAME = { punkt: both('Punkt', 'Point'), folge: both('Folge', 'Sequence'), satz: both('Satz', 'Set') };
  const equals = (x) => both(`${x.n === 4 ? 'vier' : 'drei'} ${MANY[x.r].de}`, `${x.n === 4 ? 'four' : 'three'} ${MANY[x.r].en}`); const setName = (x) => Cap(equals(x));
  /** Karten zum Nachlesen: „Herz Ass, König, Dame“. */
  const list = (cards) => { const by = [...ORDER].map((s) => cards.filter((c) => suit(c) === s).sort((a, b) => height(b) - height(a))).filter((x) => x.length); const say = (l) => by.map((x) => `${Cap(SUIT[suit(x[0])][l])} ${x.map((c) => RANK[rank(c)][l]).join(', ')}`).join('; '); return both(say('de'), say('en')); };

  function tell(state, seat, text, { sound = 'announce', tone, info, icon } = {}, ctx) { state.log.push({ seat, text, ...(tone ? { tone } : {}), ...(info ? { info } : {}), ...(icon ? { icon } : {}) }); ctx.emit({ type: 'say', seat, sound, text }); }
  /** seat zählt eine Ansage: Punkte gutschreiben und die Karten zeigen. */
  function count(state, seat, x, ctx) {
    score(state, seat, x.art, x.wert, { n: x.n, ...(x.suit ? { suit: x.suit } : {}), ...(x.r ? { r: x.r } : {}), ...(x.top != null ? { top: x.top } : {}) }); state.zeigt = { seat, art: x.art, wert: x.wert, cards: x.cards }; state.karten[seat].push(...x.cards.filter((c) => !state.karten[seat].includes(c)));
    state.bekannt[seat].push(...x.cards.filter((c) => state.hands[seat].includes(c) && !state.bekannt[seat].includes(c)));
    ctx.emit({ type: 'bonus', seat, sound: 'peg', text: x.art === 'punkt' ? both(`Punkt: ${x.n}`, `Point: ${x.n}`) : x.art === 'folge' ? both(`Folge: ${x.n}`, `Sequence: ${x.n}`) : setName(x), value: x.wert });
  }
  const loud = (x) => (x.art === 'punkt' ? both(`Punkt: ${word(x.n).de}`, `Point of ${word(x.n).en}`) : x.art === 'folge' ? both(`Folge von ${word(x.n).de}`, `Sequence of ${word(x.n).en}`) : setName(x));
  const shown = (x) => both(`Das zählt ${pkt(x.wert).de}: ${list(x.cards).de}.`, `That scores ${pkt(x.wert).en}: ${list(x.cards).en}.`);

  /** Was der Geber nach dem ersten Ausspielen zählt: seine besseren Sparten und die, in denen Vorhand nichts genannt hat. */
  const later = (state) => ARTEN.filter((art) => state.wort[art].wer === state.dealer || state.wort[art].antwort === 'keine').flatMap((art) => holds(state, state.dealer, art));
  /** Muss jetzt jemand entscheiden, ob er etwas verschweigt? Gefragt wird jeder höchstens einmal, und nur, wenn er etwas zählen könnte. */
  function ready(state) {
    if (!state.rules.verschweigen) return; const { rede } = state; const Y = state.dealer; const ask = (seat) => { state.phase = 'melden'; state.turn = seat; state.menue = false; };
    if (rede.s === 'schluss') return; if (rede.seat !== Y) { if (rede.akt === 0 && rede.s === 'sagen' && !state.gefragt[rede.seat]) ask(rede.seat); else if (rede.s === 'antwort' && !state.gefragt[Y]) { const art = ARTEN[rede.akt]; const own = holds(state, Y, art)[0]; if (own && compare(state, art, own) !== -1) ask(Y); } } else if (!state.gefragt[Y] && later(state).length) ask(Y);
  }
  /** Ansagen, über die seat noch entscheiden kann. Was schon verloren ist, gehört nicht mehr dazu. */
  function open(state, seat) {
    const mine = all(state.blatt[seat], state.rules); if (seat !== state.dealer) return mine; const { rede } = state; if (rede.seat === seat) return mine.filter((x) => state.wort[x.art].wer === seat || state.wort[x.art].antwort === 'keine');
    return mine.filter((x) => { const at = ARTEN.indexOf(x.art); return at > rede.akt || (at === rede.akt ? compare(state, x.art, x) !== -1 : state.wort[x.art].wer === seat || state.wort[x.art].antwort === 'keine'); });
  }
  /** Eigene Ansage gegen das, was Vorhand gerade genannt hat: 1 besser, -1 schlechter, 0 gleich, null erst nach der Nachfrage. */
  function compare(state, art, own) {
    const { e } = state.wort[art]; if (!own) return -1; const sign = (a, b) => Math.sign(a - b);
    if (art === 'satz') return sign(own.key, e.n * 10 + RANKS.indexOf(e.r));
    if (own.n !== e.n) return sign(own.n, e.n); const more = art === 'punkt' ? 'augen' : 'top'; return e[more] == null ? null : sign(own[more], e[more]);
  }

  /** Ein Satz des Gesprächs. */
  function speak(state, ctx) {
    const { rede } = state; const E = elder(state); const Y = state.dealer; state.zeigt = null;
    if (rede.seat === Y) { speakLater(state, ctx); return; }
    const art = ARTEN[rede.akt]; const w = state.wort[art]; const next = () => { rede.akt += 1; rede.s = rede.akt > 2 ? 'schluss' : 'sagen'; };
    const judge = (c) => {
      const own = holds(state, Y, art)[0];
      if (c === -1) { w.antwort = 'gut'; w.wer = E; tell(state, Y, both('Gut', 'Good'), { sound: 'bid', tone: 'muted', info: both('„Gut“ heißt: Ich habe nichts Besseres.', '“Good” means: I have nothing better.') }, ctx); state.satz = { was: 'gut', art }; count(state, E, holds(state, E, art)[0], ctx); rede.i = 1; if (holds(state, E, art).length > 1) rede.s = 'mehr'; else next(); } else if (c === 1) { w.antwort = 'nicht'; w.wer = Y; tell(state, Y, both('Nicht gut', 'Not good'), { sound: 'double', tone: 'red', info: both('„Nicht gut“ heißt: Ich habe etwas Besseres und zähle es nach dem ersten Ausspielen.', '“Not good” means: I have something better and will count it after the first lead.') }, ctx); state.satz = { was: 'nicht', art }; next(); } else if (c === 0) { w.antwort = 'gleich'; w.wer = -1; tell(state, Y, both('Gleich', 'Equal'), { sound: 'pass', tone: 'blue', info: both('Beide sind genau gleich gut. Dann zählt hier niemand etwas.', 'Both are exactly equal. Then nobody scores anything here.') }, ctx); state.satz = { was: 'gleich', art }; next(); } else { rede.s = 'genau'; w.frage = true; tell(state, Y, art === 'punkt' ? both('Wie viel?', 'How much?') : both('Wie hoch?', 'How high?'), { sound: 'bid', info: art === 'punkt' ? both('Beide haben gleich viele Karten. Jetzt entscheiden die Augen: Ass 11, Bilder und Zehn je 10, sonst die Zahl.', 'Both have the same number of cards. Now the pips decide: ace 11, court cards and ten 10 each, others their number.') : both('Beide Folgen sind gleich lang. Jetzt entscheidet die höchste Karte.', 'Both sequences are equally long. Now the highest card decides.') }, ctx); state.satz = { was: 'frage', art, n: own.n }; }
    };
    if (rede.s === 'sagen') {
      const x = holds(state, E, art)[0];
      if (!x) { w.antwort = 'keine'; tell(state, E, NONE[art], { sound: 'pass', tone: 'muted', info: both(`Hat ${s_(Y)} hier etwas, zählt es nach dem ersten Ausspielen.`, `If ${s_(Y)} has something here, it counts after the first lead.`) }, ctx); state.satz = { was: 'keine', art }; next(); return; }
      w.e = art === 'satz' ? { n: x.n, r: x.r } : { n: x.n }; rede.s = 'antwort'; state.satz = { was: 'sagt', art };
      tell(state, E, loud(x), { info: art === 'punkt' ? both(`${x.n} Karten in einer Farbe.`, `${x.n} cards of one suit.`) : art === 'folge' ? both(`${x.n} Karten einer Farbe in Reihe.`, `${x.n} cards of one suit in a row.`) : both(`${x.n} gleiche Karten.`, `${x.n} equal cards.`) }, ctx); return;
    }
    if (rede.s === 'antwort') { judge(compare(state, art, holds(state, Y, art)[0])); return; }
    if (rede.s === 'genau') { const x = holds(state, E, art)[0]; if (art === 'punkt') w.e.augen = x.augen; else w.e.top = x.top; rede.s = 'antwort'; state.satz = { was: 'genau', art }; tell(state, E, art === 'punkt' ? Cap(word(x.augen)) : Cap(UPTO[RANKS[x.top]]), { info: art === 'punkt' ? both(`${x.n} Karten mit zusammen ${x.augen} Augen.`, `${x.n} cards with ${x.augen} pips together.`) : both(`Eine Folge von ${x.n} ${UPTO[RANKS[x.top]].de}.`, `A sequence of ${x.n} ${UPTO[RANKS[x.top]].en}.`) }, ctx); return; }
    const rest = holds(state, E, art); const x = rest[rede.i]; tell(state, E, art === 'folge' ? both(`Dazu eine von ${word(x.n).de}`, `And one of ${word(x.n).en}`) : both(`Dazu ${equals(x).de}`, `And ${equals(x).en}`), { info: shown(x) }, ctx); state.satz = { was: 'mehr', art }; count(state, E, x, ctx); rede.i += 1; if (rede.i >= rest.length) next();
  }
  /** Alle zwölf Karten stecken in Ansagen, die zählen: Carte rouge. */
  function rouge(state, seat, ctx) { if (state.rules.rouge && state.karten[seat].length === 12) { score(state, seat, 'rouge', 20); ctx.emit({ type: 'bonus', seat, text: 'Carte rouge', value: 20 }); } }
  function finishElder(state, ctx) { const E = elder(state); rouge(state, E, ctx); repique(state, E, false, ctx); state.phase = 'spiel'; state.turn = E; state.rede = null; state.zeigt = null; state.satz = null; }
  /** Nach dem ersten Ausspielen zählt der Geber. */
  function speakLater(state, ctx) {
    const { rede } = state; const Y = state.dealer; const items = later(state); const x = items[rede.i];
    if (x) { tell(state, Y, loud(x), { info: shown(x) }, ctx); state.satz = { was: 'zaehlt', art: x.art }; count(state, Y, x, ctx); rede.i += 1; if (rede.i < items.length) return; } else { tell(state, Y, both('Ich zähle nichts', 'Nothing to count'), { sound: 'pass', tone: 'muted' }, ctx); state.satz = { was: 'nichts' }; }
    rede.s = 'schluss';
  }
  function close(state, ctx) {
    const E = elder(state); const Y = state.dealer; state.zeigt = null; state.fertig = true; state.rede = null; state.satz = null; rouge(state, Y, ctx); repique(state, E, true, ctx); repique(state, Y, true, ctx); state.phase = 'spiel'; state.turn = Y;
    if (reached(state, true)) return; pique(state, ctx); reached(state);
  }

  /* ------------------------------------------------------------ Stiche */
  function playable(state, seat) { const hand = state.hands[seat]; if (!state.trick.length) return hand; const led = suit(state.trick[0].card); const same = hand.filter((c) => suit(c) === led); return same.length ? same : hand; }
  const worthy = (state, card) => state.rules.ausspiel === 'jede' || height(card) >= 3;      // Hausregel: Nur ab der Zehn gibt es Punkte
  const beats = (state, card, lead) => (suit(card) === suit(lead) ? height(card) > height(lead) : !!state.trumpf && suit(card) === state.trumpf);

  function put(state, seat, card, ctx) {
    const { trick } = state; state.hands[seat] = state.hands[seat].filter((c) => c !== card); state.bekannt[seat] = state.bekannt[seat].filter((c) => c !== card); state.gespielt[seat].push(card); state.neu[seat] = [];
    if (trick.length && suit(card) !== suit(trick[0].card)) state.voids[seat][suit(trick[0].card)] = true; trick.push({ seat, card });
    if (trick.length === 2) { state.phase = 'stich'; state.turn = null; return; }
    if (worthy(state, card)) score(state, seat, 'spiel', 1); state.turn = 1 - seat;
    if (state.fertig) { pique(state, ctx); reached(state); return; }
    if (state.rules.liegen === 'beide') state.gesehen[seat] = [...new Set([...state.gesehen[seat], ...state.talon])];                // Vorhand hat ausgespielt und darf jetzt auch hineinsehen
    if (ARTEN.some((art) => state.wort[art].wer === state.dealer || state.wort[art].antwort === 'keine')) { state.phase = 'ansagen'; state.turn = null; state.rede = { seat: state.dealer, i: 0, s: 'zaehlen' }; ready(state); } else close(state, ctx);
  }
  function collect(state, ctx) {
    const [a, b] = state.trick; const w = beats(state, b.card, a.card) ? b.seat : a.seat; const last = !state.hands[0].length; let n = 0; const card = w === b.seat ? b.card : a.card;
    if (w === b.seat && worthy(state, card)) n += 1; if (last && state.rules.letzter) n += 1; if (n) score(state, w, 'spiel', n);
    state.stiche[w] += 1; state.last = { winner: w, cards: state.trick }; state.trick = []; state.phase = 'spiel'; state.turn = w; const all = w === a.seat && worthy(state, card) ? n + 1 : n; ctx.emit({ type: 'trick', seat: w, value: all, ...(all ? { text: `+${all}` } : {}) });
    pique(state, ctx); if (reached(state)) return; if (!last) return;
    const top = state.stiche[0] === state.stiche[1] ? null : state.stiche[0] > state.stiche[1] ? 0 : 1;
    if (top != null) { const full = state.stiche[top] === 12; score(state, top, 'stiche', full ? 40 : 10); ctx.emit({ type: 'bonus', seat: top, text: full ? both('Kapott!', 'Capot!') : both('Meiste Stiche', 'Most tricks'), value: full ? 40 : 10, ...(full ? { big: true } : {}) }); }
    if (!reached(state)) { state.phase = 'ende'; state.turn = null; }
  }

  /* ------------------------------------------------------------ Texte */
  const target = (state) => ({ rubikon: 6, club: 4 })[state.partie] || 0;
  function roundName(state) { const n = target(state); if (!n) return both(`Runde ${state.nr}`, `Deal ${state.nr}`); return state.nr > n ? both(`Zusatzrunde ${state.nr - n} von 2`, `Extra deal ${state.nr - n} of 2`) : both(`Runde ${state.nr} von ${n}`, `Deal ${state.nr} of ${n}`); }

  /** Der Satz unter dem Tisch übersetzt das Gespräch in Alltagssprache. */
  function comment(state, seat) {
    const x = state.satz; const E = elder(state); const Y = state.dealer; const { rede } = state; const me = seat === E; const you = seat === Y;
    if (!x) return rede.seat === Y ? (you ? both('Jetzt zählst du deine Ansagen', 'Now you count your declarations') : both(`Jetzt zählt ${s_(Y)}`, `Now ${s_(Y)} counts`)) : me ? both('Du sagst zuerst an', 'You declare first') : both(`${s_(E)} sagt zuerst an`, `${s_(E)} declares first`);
    const w = x.art && state.wort[x.art]; const e = w?.e; const the = x.art && NAME[x.art].en.toLowerCase(); const den = { punkt: 'Der Punkt', folge: 'Die Folge', satz: 'Der Satz' }[x.art];
    if (x.was === 'keine') return both(`${me ? 'Du nennst' : `${s_(E)} nennt`} ${NONE[x.art].de.replace('Kein ', 'keinen ').replace('Keine', 'keine')}`, `${me ? 'You declare' : `${s_(E)} declares`} no ${the}`);
    if (x.was === 'sagt') { const what = x.art === 'punkt' ? both(`${word(e.n).de} Karten einer Farbe`, `${word(e.n).en} cards of one suit`) : x.art === 'folge' ? both(`${word(e.n).de} Karten in Reihe`, `${word(e.n).en} cards in a row`) : equals(e); return both(`${me ? 'Du nennst' : `${s_(E)} nennt`} ${what.de}`, `${me ? 'You declare' : `${s_(E)} declares`} ${what.en}`); }
    if (x.was === 'frage') return x.art === 'punkt' ? both(`Gleich viele Karten. ${you ? 'Du fragst' : `${s_(Y)} fragt`} nach den Augen`, `Same number of cards. ${you ? 'You ask' : `${s_(Y)} asks`} for the pips`) : both(`Gleich lang. ${you ? 'Du fragst' : `${s_(Y)} fragt`} nach der höchsten Karte`, `Same length. ${you ? 'You ask' : `${s_(Y)} asks`} for the top card`);
    if (x.was === 'genau') return x.art === 'punkt' ? both(`${e.n} Karten mit zusammen ${e.augen} Augen`, `${e.n} cards with ${e.augen} pips together`) : both(`Die Folge geht ${UPTO[RANKS[e.top]].de}`, `The sequence goes ${UPTO[RANKS[e.top]].en}`);
    if (x.was === 'gut') return both(`${den} geht an ${me ? 'dich' : s_(E)}`, `The ${the} goes to ${me ? 'you' : s_(E)}`);
    if (x.was === 'mehr') return both(`Mit ${x.art === 'folge' ? 'der besten Folge' : 'dem besten Satz'} zählen auch die übrigen`, `With the best ${the} the others count too`);
    if (x.was === 'nicht') return you ? both(`${den} geht an dich, du zählst später`, `The ${the} goes to you, you count it later`) : both(`${den} geht an ${s_(Y)}`, `The ${the} goes to ${s_(Y)}`);
    if (x.was === 'gleich') return both(`Genau gleich: ${{ punkt: 'Den Punkt', folge: 'Die Folge', satz: 'Den Satz' }[x.art]} zählt niemand`, `Exactly equal: nobody scores the ${the}`);
    if (x.was === 'nichts') return you ? both('Du hast nichts zu zählen', 'You have nothing to count') : both(`${s_(Y)} hat nichts zu zählen`, `${s_(Y)} has nothing to count`);
    return you ? both('Jetzt zählst du deine Ansagen', 'Now you count your declarations') : both(`Jetzt zählt ${s_(Y)}`, `Now ${s_(Y)} counts`);
  }

  function prompt(state, seat) {
    const { phase, turn, trick, wahl } = state; const mine = seat === turn; const E = elder(state);
    if (phase === 'ende') return state.am != null ? both('Das Ziel ist erreicht', 'The goal is reached') : both('Runde beendet', 'Deal over');
    if (phase === 'blanche' && seat === state.dran) return mine ? both('Kein einziges Bild! Sagst du Carte blanche an?', 'Not a single court card! Do you declare carte blanche?') : both('Kein einziges Bild: Das ist Carte blanche', 'Not a single court card: that is carte blanche');
    if (phase === 'blanche' || phase === 'tauschen') {
      if (seat !== state.dran) return both(`${s_(state.dran)} tauscht Karten`, `${s_(state.dran)} is exchanging cards`); const max = most(state, seat); const n = wahl.length;
      if (!n) return least(state, seat) ? both(max > 1 ? `Such 1 bis ${max} Karten zum Tauschen aus` : 'Such eine Karte zum Tauschen aus', max > 1 ? `Choose 1 to ${max} cards to exchange` : 'Choose one card to exchange') : both(`Such bis zu ${max} Karten aus, oder behalte alle`, `Choose up to ${max} cards, or keep them all`);
      return n === max ? both(max > 1 ? `Alle ${max} gewählt. Bestätige den Tausch` : 'Bestätige den Tausch', max > 1 ? `All ${max} chosen. Confirm the exchange` : 'Confirm the exchange') : both(`Noch bis zu ${max - n}, oder bestätige`, `Up to ${max - n} more, or confirm`);
    }
    if (phase === 'melden') return mine ? (state.menue ? both('Tipp an, was du verschweigen willst', 'Tap what to keep quiet') : seat === E ? both('Sag an, was du hast', 'Declare what you have') : state.rede.seat === seat ? both('Jetzt zählst du, was besser ist', 'Now you count what is better') : both('Da kannst du mithalten. Sagst du es?', 'You can match that. Will you say so?')) : both(`${s_(turn)} überlegt`, `${s_(turn)} is thinking`);
    if (phase === 'ansagen') return comment(state, seat);
    if (phase === 'stich') { const w = beats(state, trick[1].card, trick[0].card) ? trick[1].seat : trick[0].seat; return w === seat ? both('Der Stich geht an dich', 'You take the trick') : both(`Der Stich geht an ${s_(w)}`, `${s_(w)} takes the trick`); }
    if (!mine) return both(`${s_(turn)} ist dran`, `${s_(turn)} to play`); if (!trick.length) return both('Du spielst aus', 'You lead');
    const led = suit(trick[0].card); if (state.hands[seat].some((c) => suit(c) === led)) return both(`Du bist dran: ${SUIT[led].de} bedienen`, `Your turn: follow ${SUIT[led].en}`);
    return state.trumpf && state.hands[seat].some((c) => suit(c) === state.trumpf) ? both(`Kein ${SUIT[led].de}: Trumpf gewinnt, alles andere verliert`, `No ${SUIT[led].en}: a trump wins, anything else loses`) : both(`Kein ${SUIT[led].de}: Wirf ab, was du am wenigsten brauchst`, `No ${SUIT[led].en}: throw off what you need least`);
  }

  function tip(state, seat) {
    const { phase, turn, trick, rules } = state; if (seat < 0 || turn !== seat) return null; const hand = state.hands[seat]; const E = elder(state);
    if (phase === 'blanche') return both('Carte blanche bringt 10 Punkte, verrät aber, dass du keinen König, keine Dame und keinen Buben hast.', 'Carte blanche scores 10 points but gives away that you hold no king, queen or jack.');
    if (phase === 'tauschen') {
      const three = setsOf(hand)[0]; const p = pointOf(hand, rules); if (three?.n === 3) return both(`Du hast ${equals(three).de}. Zu viert bringen sie 14 Punkte statt 3.`, `You have ${equals(three).en}. All four of them score 14 points instead of 3.`);
      if (seat === E) return p.n >= 5 ? both(`Behalte deine lange Farbe ${SUIT[p.suit].de} und die Asse. Weg mit kleinen Karten der anderen Farben.`, `Keep your long suit, ${SUIT[p.suit].en}, and your aces. Get rid of small cards in the other suits.`) : both('Sammle eine lange Farbe und behalte hohe Karten. Meist lohnt es sich, alle fünf zu tauschen.', 'Build a long suit and keep high cards. It usually pays to exchange all five.');
      return both('Du spielst nicht aus. Behalte in jeder Farbe etwas Hohes, damit der andere nicht alle Stiche macht.', 'You do not lead. Keep something high in every suit so that your opponent cannot take every trick.');
    }
    if (phase === 'melden') return both('Was du verschweigst, bringt keine Punkte, auch später nicht. Fast immer sagt man alles an.', 'Whatever you keep quiet scores nothing, not even later. Almost always you declare everything.');
    if (phase !== 'spiel') return null; const left = 12 - state.stiche[0] - state.stiche[1];
    if (!trick.length) return state.stiche[seat] === 6 ? both('Noch ein Stich, dann hast du die Mehrheit. Das bringt 10 Punkte.', 'One more trick gives you the majority. That is worth 10 points.') : left === 12 ? both('Jede Karte, die du ausspielst, bringt einen Punkt. Fang mit deiner langen Farbe und den hohen Karten an.', 'Every card you lead scores a point. Start with your long suit and its high cards.') : both('Spiel zuerst Karten aus, die sicher gewinnen. So bleibst du am Zug.', 'Lead cards that are sure to win first. That way you keep the lead.');
    const led = suit(trick[0].card); const same = hand.filter((c) => suit(c) === led); if (!same.length) return both('Wirf eine niedrige Karte ab. Behalte, was später noch einen Stich machen kann.', 'Throw off a low card. Keep whatever may still win a trick later.');
    return same.some((c) => beats(state, c, trick[0].card)) ? both('Die höchste Karte der Farbe gewinnt. Nimm den Stich mit der kleinsten, die reicht.', 'The highest card of the suit wins. Take the trick with the smallest one that does.') : both('Darüber kommst du nicht. Gib deine kleinste.', 'You cannot beat it. Play your smallest.');
  }

  /* ------------------------------------------------------------ Übersicht der Ansagen */
  const short = (x) => (x.art === 'punkt' ? both(`${x.n}`, `${x.n}`) : x.art === 'folge' ? both(`${x.n} bis ${RANK[RANKS[x.top]].de}`, `${x.n} to ${RANK[RANKS[x.top]].en}`) : both(`${x.n} ${MANY[x.r].de}`, `${x.n} ${MANY[x.r].en}`));
  /** Eine Zeile je Sparte, eine Spalte je Sitz. Eigenes steht von Anfang an da, vom anderen nur, was er gesagt hat. */
  function overview(state, seat) {
    const E = elder(state); const Y = state.dealer; const row = (art) => {
      const w = state.wort[art]; const got = (i) => state.posten.filter((x) => x.seat === i && x.art === art); const tone = (i) => (w.wer === i ? 'gold' : w.wer != null || (w.antwort === 'keine' && (i === E || state.fertig)) ? (w.wer === -1 ? 'blue' : 'muted') : '');
      return { label: NAME[art], cells: [0, 1].map((i) => {
        const g = got(i); const more = (n) => (n > 1 ? ` +${n - 1}` : '');
        if (g.length) { const t = short(g[0]); return { text: both(t.de + more(g.length), t.en + more(g.length)), ...(g[0].suit ? { icon: g[0].suit } : {}), tone: 'gold' }; }
        if (i === seat) { const x = holds(state, i, art); if (!x.length) return { text: all(state.blatt[i], state.rules).some((y) => y.art === art) ? both('verschwiegen', 'kept quiet') : both('nichts', 'nothing'), tone: 'muted' }; const t = short(x[0]); return { text: both(t.de + (art === 'punkt' ? ` (${x[0].augen})` : more(x.length)), t.en + (art === 'punkt' ? ` (${x[0].augen})` : more(x.length))), ...(x[0].suit ? { icon: x[0].suit } : {}), tone: w.wer === i && i === Y ? 'gold' : tone(i) }; }
        if (i === E) { if (w.antwort === 'keine') return { text: both('nichts', 'nothing'), tone: 'muted' }; if (!w.e) return { text: '?', tone: 'muted' }; const { e } = w; return { text: art === 'satz' ? short({ art, ...e }) : art === 'folge' && e.top != null ? short({ art, ...e }) : e.augen != null ? `${e.n} (${e.augen})` : String(e.n), tone: tone(i) }; }
        if (w.wer === Y) return { text: both('besser', 'better'), tone: 'gold' }; if (w.antwort === 'gleich') return { text: both('gleich', 'equal'), tone: 'blue' }; if (w.antwort === 'gut') return { text: both('weniger', 'less'), tone: 'muted' };
        return { text: state.fertig && w.antwort === 'keine' ? both('nichts', 'nothing') : '?', tone: 'muted' };
      }) };
    };
    return { rows: ARTEN.map(row) };
  }
  function talk(state, seat) {
    const live = ['melden', 'ansagen'].includes(state.phase); if (!state.wort || (!live && !state.log.length)) return null; const E = elder(state);
    const swaps = [E, state.dealer].map((i) => { const n = state.tausch[i]; const info = []; if (i === seat && n) info.push(both(`Weggelegt: ${list(state.weg[i]).de}.`, `Discarded: ${list(state.weg[i]).en}.`)); if (i === seat && state.gesehen[i].length) info.push(both(`Im Talon gesehen: ${list(state.gesehen[i]).de}.`, `Seen in the talon: ${list(state.gesehen[i]).en}.`)); const text = (l) => info.map((x) => x[l]).join(' '); return { seat: i, text: n ? both(`tauscht ${n}`, `exchanges ${n}`) : both('tauscht nichts', 'keeps all'), tone: 'muted', ...(info.length ? { info: both(text('de'), text('en')) } : {}) }; });
    return { title: both('Tausch und Ansagen', 'Exchange and declarations'), first: E, live, cells: [...state.log.filter((x) => x.blanche), ...swaps, ...state.log.filter((x) => !x.blanche)].map(({ blanche, ...x }) => x), grid: overview(state, seat) };
  }

  /* ------------------------------------------------------------ Ergebnis */
  const quiet = (state, seat) => all(state.blatt[seat] || [], state.rules).filter((x) => state.still[seat].includes(x.id));
  function result(state) {
    if (state.phase !== 'ende') return null; const f = factor(state); const S = [0, 1]; const { stand } = state;
    if (state.foul != null) { const o = 1 - state.foul; const p = S.map((i) => (i === o ? (stand[o] + 40) * f : 0)); return finish(state, { points: p, winners: [o], title: both(`Foul: ${s_(state.foul)}`, `Foul: ${s_(state.foul)}`), lines: [{ label: both(`${s_(o)}: bisher gezählt`, `${s_(o)}: scored so far`), value: String(stand[o]) }, { label: both(`${s_(o)}: alle Stiche`, `${s_(o)}: all tricks`), value: '40' }], notes: [], heads: S.map((i) => (i === o ? both('Glück gehabt!', 'Lucky you!') : both('Gefailt!', 'Foul!'))) }); }
    const lines = []; const notes = [];
    for (const i of [elder(state), state.dealer]) {
      const mine = state.posten.filter((x) => x.seat === i); const add = (de, en, v) => lines.push({ label: both(`${s_(i)}: ${de}`, `${s_(i)}: ${en}`), value: String(v) }); const said = mine.filter((x) => x.art in RANG); const parts = { de: [], en: [] };
      for (const x of said) { const t = x.art === 'blanche' ? both('Carte blanche', 'carte blanche') : x.art === 'rouge' ? both('Carte rouge', 'carte rouge') : x.art === 'punkt' ? both(`Punkt ${x.p}`, `point ${x.p}`) : x.art === 'folge' ? both(`Folge ${x.p}`, `sequence ${x.p}`) : equals(x); parts.de.push(t.de); parts.en.push(t.en); }
      if (said.length) add(Cap(parts.de.join(', ')), Cap(parts.en.join(', ')), kit.sum(said, (x) => x.p)); for (const x of mine) if (x.art === 'repique') add('Repique', 'Repique', 60); else if (x.art === 'pique') add('Pique', 'Pique', 30);
      if (state.spiel[i]) add('Ausspielen und Stiche', 'Leads and tricks', state.spiel[i]); for (const x of mine) if (x.art === 'stiche') { if (x.p === 40) add('Kapott, alle zwölf Stiche', 'Capot, all twelve tricks', 40); else add(`Meiste Stiche (${state.stiche[i]})`, `Most tricks (${state.stiche[i]})`, 10); }
    }
    for (const i of S) { const q = quiet(state, i); if (q.length) { const t = (l) => q.map((x) => (x.art === 'satz' ? setName(x)[l] : `${NAME[x.art][l]} ${l === 'de' ? 'von' : 'of'} ${x.n}`)).join(', '); notes.push(both(`${s_(i)}: verschwiegen und nicht gezählt: ${t('de')}.`, `${s_(i)}: kept quiet and not counted: ${t('en')}.`)); } }
    if (f > 1) notes.push(both('Diese Runde zählt doppelt.', 'This deal counts double.'));
    const points = stand.map((n) => n * f); const best = Math.max(...points); const winners = S.filter((i) => points[i] === best);
    const feats = S.map((i) => [ARTEN.every((art) => state.posten.some((x) => x.seat === i && x.art === art)) && 'dreifach', state.gross[i] === 'repique' && 'repique', state.posten.some((x) => x.seat === i && x.art === 'folge' && x.p > 14) && 'quinte', state.stiche[i] === 12 && 'kapott'].filter(Boolean));
    return finish(state, { feats, points, winners, lines, notes, title: winners.length > 1 ? both(`Unentschieden: ${points[0]} zu ${points[1]}`, `Level: ${points[0]} to ${points[1]}`) : both(`${s_(winners[0])}: ${best} zu ${points[1 - winners[0]]}`, `${s_(winners[0])}: ${best} to ${points[1 - winners[0]]}`), heads: points.map((n) => both(`Du zählst ${n}`, `You score ${n}`)) });
  }
  /** Ist die Partie zu Ende? Dann steht hier auch, was sie wert ist. */
  function finish(state, r) {
    const tot = r.points.map((p, i) => p + state.sum[i]); const n = target(state); const even = tot[0] === tot[1]; const feats = r.feats || [[], []]; const out = { ...r, feats }; if (!feats.some((x) => x.length)) delete out.feats;
    const over = state.partie === 'cent' ? state.am != null || (Math.max(...tot) >= state.ziel && !even) : state.nr === n ? !even || state.gleichstand === 'teilen' : state.nr >= n + 2;
    if (!over) { if (state.nr === n && even) out.notes = [...r.notes, both('Gleichstand nach der letzten Runde: Es folgen zwei weitere.', 'Level after the last deal: two more follow.')]; return out; }
    if (even) return { ...out, matchOver: true, pay: [0, 0], notes: [...r.notes, both(`Die Partie endet unentschieden: ${tot[0]} zu ${tot[1]}.`, `The match is drawn: ${tot[0]} to ${tot[1]}.`)] };
    const w = state.am ?? (tot[0] > tot[1] ? 0 : 1); const l = 1 - w; let pay = Math.abs(tot[w] - tot[l]); let note;
    if (state.partie === 'cent') { const double = state.doppelt && tot[l] < 50; pay = Math.max(1, pay) * (double ? 2 : 1); note = both(`${s_(w)} erreicht ${state.ziel} zuerst, es steht ${tot[w]} zu ${tot[l]}.${double ? ' Unter 50 zählt die Niederlage doppelt.' : ''}`, `${s_(w)} is first to ${state.ziel}, ${tot[w]} to ${tot[l]}.${double ? ' Losing with less than 50 counts double.' : ''}`); } else {
      const wet = tot[l] < state.grenze; pay = 100 + (wet ? tot[w] + tot[l] : pay);
      note = wet ? both(`Partie ${tot[w]} zu ${tot[l]}. ${s_(l)}: unter ${state.grenze}, also nicht über den Rubikon. Beide Summen zählen zusammen, plus 100: ${pay}.`, `Match ${tot[w]} to ${tot[l]}. ${s_(l)}: below ${state.grenze}, so short of the Rubicon. Both totals are added, plus 100: ${pay}.`) : both(`Partie ${tot[w]} zu ${tot[l]}. Der Abstand zählt, plus 100: ${pay}.`, `Match ${tot[w]} to ${tot[l]}. The difference counts, plus 100: ${pay}.`); if (wet) out.feats = feats.map((x, i) => (i === w ? [...x, 'rubikon'] : x));
    }
    return { ...out, matchOver: true, pay: [0, 1].map((i) => (i === w ? pay : -pay)), notes: [...r.notes, note] };
  }

  /** Wie oft widerspricht dieses Blatt (zwölf Karten) dem, was seat gesagt hat? Verschweigen ist erlaubt, deshalb ist es nur ein Hinweis. */
  function clash(state, seat, hand, away) {
    let n = 0; if (state.blanche[seat]) n += away.filter(isCourt).length + Math.max(0, hand.filter(isCourt).length - (state.tausch[seat] || 0)); if (!state.wort || state.tausch[seat] == null) return n; const have = all(hand, state.rules);
    for (const art of ARTEN) {
      const w = state.wort[art]; const mine = have.filter((x) => x.art === art); const best = mine[0]; if (w.antwort === 'keine' && (seat !== state.dealer || state.fertig)) { if (seat !== state.dealer ? art !== 'punkt' && best : best && !state.posten.some((x) => x.seat === seat && x.art === art)) n += 1; continue; } if (!w.e) continue;
      if (seat !== state.dealer) { if (!best || best.n !== w.e.n || (w.e.augen != null && best.augen !== w.e.augen) || (w.e.top != null && best.top !== w.e.top) || (w.e.r && best.r !== w.e.r)) n += 1; } else if (w.antwort) { const c = compare(state, art, best); if (c !== { gut: -1, nicht: 1, gleich: 0 }[w.antwort]) n += 1; if (w.wer === seat && state.fertig && mine.length !== state.posten.filter((x) => x.seat === seat && x.art === art).length) n += 1; } else if (w.frage && best?.n !== w.e.n) n += 1;
    }
    return n;
  }

  return {
    /* Für ai.js und die Tests */
    pointOf, runsOf, setsOf, all, playable, elder, clash, open, RANKS, factor, target, word,

    setup(ctx) {
      const o = ctx.options; const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng); const E = 1 - ctx.dealer; const hands = [[], []];
      for (let i = 0; i < 24; i++) hands[(i >> 1) % 2 ? ctx.dealer : E].push(cards[i]); const talon = cards.slice(24); ctx.emit({ type: 'deal' }); const two = (f) => [f(), f()];
      const state = {
        phase: 'tauschen', turn: E, dran: E, dealer: ctx.dealer, hands: hands.map(sorted), talon, wahl: [], weg: two(() => []), tausch: [null, null], neu: two(() => []), gesehen: two(() => []), bekannt: two(() => []),
        rules: { punkt: o.punkt, ausspiel: o.ausspiel, letzter: o.letzter, boni: o.boni, blanche: o.blanche, rouge: o.rouge, geber: o.geber, vorhandsieht: o.vorhandsieht, liegen: o.liegen, verschweigen: o.verschweigen },
        partie: o.partie, ziel: o.partie === 'cent' ? o.ziel : 0, grenze: o.grenze, gleichstand: o.gleichstand, doppelt: o.doppelt, nr: ctx.round, sum: (ctx.totals || [0, 0]).slice(), karte: o.trumpf ? talon[7] : null, trumpf: o.trumpf ? suit(talon[7]) : null,
        blanche: [false, false], blatt: two(() => []), still: two(() => []), gefragt: [false, false], menue: false, wort: { punkt: {}, folge: {}, satz: {} }, rede: null, satz: null, zeigt: null, karten: two(() => []), log: [], fertig: false, gross: [null, null],
        stand: [0, 0], zurueck: [0, 0], spiel: [0, 0], posten: [], trick: [], last: null, gespielt: two(() => []), stiche: [0, 0], voids: two(() => ({})), am: null, foul: null,
      };
      toExchange(state, E); return state;
    },

    turn: (state) => (state.phase === 'stich' || state.phase === 'ansagen' || state.phase === 'ende' ? null : state.turn),

    auto(state) {
      const { phase, rede } = state;
      if (phase === 'stich') return { id: 'stich', delay: 1000 }; if (phase === 'blanche' && state.turn == null) return { id: 'blanche', delay: 1200 };
      if (phase !== 'ansagen') return null; const long = state.zeigt ? 1900 : rede.s === 'schluss' ? 900 : 1150; const Y = rede.seat === state.dealer; return { id: rede.s === 'schluss' ? `schluss:${Y ? 'geber' : 'vorhand'}` : `rede:${Y ? `geber:${rede.i}` : `${ARTEN[rede.akt]}:${rede.s === 'antwort' && state.wort[ARTEN[rede.akt]].frage ? 'urteil' : rede.s}`}`, delay: rede.akt === 0 && rede.s === 'sagen' && !state.log.length ? 700 : long };
    },

    legal(state, seat) {
      const { phase } = state; if (seat !== state.turn || !(seat >= 0)) return [];
      if (phase === 'blanche') return [{ id: 'blanche', label: both('Carte blanche: 10 Punkte', 'Carte blanche: 10 points'), tone: 'gold' }, { id: 'still', label: both('Verschweigen', 'Keep quiet'), tone: 'muted' }];
      if (phase === 'tauschen') {
        const { wahl } = state; const max = most(state, seat); const n = wahl.length; const out = state.hands[seat].filter((c) => n < max || wahl.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: wahl.includes(card) }));
        if (n >= least(state, seat)) out.push({ id: 'tauschen', order: 1, label: n ? both(n === 1 ? 'Eine Karte tauschen' : `${n} Karten tauschen`, n === 1 ? 'Exchange one card' : `Exchange ${n} cards`) : both('Nichts tauschen', 'Exchange nothing'), tone: n ? 'gold' : 'muted' }); return out;
      }
      if (phase === 'melden') {
        const go = { id: 'ansagen', label: state.menue ? both('So ansagen', 'Declare like this') : both('Ansagen', 'Declare'), tone: 'gold', pace: 0.5 }; if (!state.menue) return [go, { id: 'verschweigen', label: both('Etwas verschweigen', 'Keep something quiet'), tone: 'muted' }];
        return [...open(state, seat).map((x) => ({ id: `aus:${x.id}`, label: x.art === 'punkt' ? both(`Punkt: ${x.n}`, `Point: ${x.n}`) : x.art === 'folge' ? both(`Folge: ${short(x).de}`, `Sequence: ${short(x).en}`) : setName(x), ...(x.suit ? { icon: x.suit } : {}), tone: state.still[seat].includes(x.id) ? 'muted' : 'green', selected: !state.still[seat].includes(x.id), group: both('Das sagst du an', 'You will declare') })), go];
      }
      return phase === 'spiel' ? playable(state, seat).map((card) => ({ id: `play:${card}`, card })) : [];
    },

    /** Ohne Spielhilfe steht der Tauschknopf auch da, wenn noch nichts gewählt ist. */
    tempting(state, seat) { return state.phase === 'tauschen' && seat === state.turn && !state.wahl.length && least(state, seat) ? [{ id: 'nichts', order: 1, label: both('Nichts tauschen', 'Exchange nothing'), tone: 'muted', why: both('Mindestens eine Karte musst du tauschen', 'You have to exchange at least one card') }] : []; },

    apply(state, seat, id, ctx) {
      const [verb] = id.split(':'); const arg = id.slice(verb.length + 1);
      if (verb === 'play') put(state, seat, arg, ctx); else if (verb === 'stich') collect(state, ctx); else if (verb === 'wahl') state.wahl = state.wahl.includes(arg) ? state.wahl.filter((c) => c !== arg) : [...state.wahl, arg]; else if (verb === 'tauschen') exchange(state, seat, ctx);
      else if (verb === 'blanche') { const i = state.dran; state.blanche[i] = true; score(state, i, 'blanche', 10); state.log.push({ seat: i, blanche: true, text: 'Carte blanche', info: both('Ein Blatt ohne König, Dame und Bube zählt 10 Punkte.', 'A hand without king, queen and jack scores 10 points.') }); ctx.emit({ type: 'bonus', seat: i, text: 'Carte blanche', value: 10 }); state.phase = 'tauschen'; state.turn = i; } else if (verb === 'still') { state.phase = 'tauschen'; state.turn = state.dran; } else if (verb === 'verschweigen') state.menue = true; else if (verb === 'aus') { const q = state.still[seat]; state.still[seat] = q.includes(arg) ? q.filter((x) => x !== arg) : [...q, arg]; } else if (verb === 'ansagen') { state.gefragt[seat] = true; state.menue = false; state.phase = 'ansagen'; state.turn = null; } else if (verb === 'rede') { speak(state, ctx); if (state.phase === 'ansagen') ready(state); } else if (verb === 'schluss') { if (state.rede.seat === state.dealer) close(state, ctx); else finishElder(state, ctx); }
    },

    explain(state, seat, id) {
      const [verb, card] = id.split(':'); const { trick } = state; const hand = state.hands[seat];
      if (verb === 'blanche') return both('zehn sichere Punkte sind mehr wert als das Geheimnis', 'ten sure points are worth more than the secret'); if (verb === 'ansagen') return both('verschweigen lohnt sich hier nicht', 'keeping quiet does not pay here');
      if (verb === 'verschweigen' || verb === 'aus') return both('hier machen eigene Punkte die Rechnung nur größer', 'your own points only make the bill bigger here');
      if (verb === 'tauschen') return both('was bleibt, hat die besten Aussichten', 'what stays has the best prospects');
      if (verb === 'wahl') { if (state.wahl.includes(card)) return both('die behältst du besser', 'you had better keep that one'); const same = hand.filter((c) => suit(c) === suit(card)); return height(card) < 3 ? both('niedrig und für keine Ansage gut', 'low and no good for any declaration') : same.length < 4 ? both(`in ${SUIT[suit(card)].de} hast du ohnehin wenig`, `you have few ${SUIT[suit(card)].en} anyway`) : both('die übrigen Karten bringen mehr', 'your other cards promise more'); }
      if (verb !== 'play') return null; const gone = [...state.gespielt[0], ...state.gespielt[1], ...hand, ...state.weg[seat], ...state.gesehen[seat].filter((c) => state.talon.includes(c))]; const over = [...RANKS].filter((r) => RANKS.indexOf(r) > height(card) && !gone.includes(`${suit(card)}${r}.0`)).length;
      if (!trick.length) return !over && !(state.trumpf && suit(card) !== state.trumpf) ? both('die kann niemand mehr schlagen', 'nobody can beat it any more') : hand.filter((c) => suit(c) === suit(card)).length > 3 ? both('in dieser langen Farbe machst du später Stiche', 'this long suit will win you tricks later') : both('damit gibst du am wenigsten her', 'that gives away the least');
      if (beats(state, card, trick[0].card)) return both('das reicht für den Stich, und dann spielst du aus', 'that is enough to win the trick, and then you lead'); return suit(card) === suit(trick[0].card) ? both('den Stich gewinnst du nicht, also spar deine hohen Karten', 'you do not want this trick, so save your high cards') : both('die brauchst du am wenigsten', 'it is the one you need least');
    },

    view(state, seat) {
      const { phase, hands, trick, wahl } = state; const over = phase === 'ende'; const swapping = phase === 'tauschen' || phase === 'blanche'; const E = elder(state); const talking = phase === 'ansagen' || phase === 'melden'; const lit = talking && state.zeigt?.seat === seat ? new Set(state.zeigt.cards) : null; const z = talking && state.zeigt && state.zeigt.seat !== seat ? state.zeigt : null; const showing = new Set(z ? z.cards : []);
      const face = (c) => show(c, { ...(state.neu[seat].includes(c) && (swapping || (talking && state.log.length < 2)) ? { mark: both('neu', 'new'), from: 'talon' } : {}), ...(lit?.has(c) ? { up: true } : {}) });
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.map(face) : over ? h.map((c) => show(c)) : hide(h.filter((c) => !showing.has(c)).length, `h${i}-`) })); const left = state.talon.length;
      if (z) zones.push({ id: 'zeigt', kind: 'row', line: 1, step: 0.62, label: both(`${NAME[z.art].de}: ${z.wert}`, `${NAME[z.art].en}: ${z.wert}`), cards: z.cards.filter((c) => !trick.some((t) => t.card === c)).map((c) => show(c, { from: `hand${z.seat}` })) });
      else if (swapping || (talking && !trick.length)) {
        const seen = seat >= 0 ? state.gesehen[seat].filter((c) => state.talon.includes(c)) : []; const turned = state.karte && state.talon.includes(state.karte) && !seen.includes(state.karte); const backs = left - (turned ? 1 : 0);
        if (swapping && left) zones.push({ id: 'talon', kind: 'stack', count: left, label: both('Talon', 'Talon'), cards: [...(turned ? [show(state.karte, { turned: true })] : []), ...hide(Math.min(2, backs), 'talon')] });
        if (seen.length) zones.push({ id: 'gesehen', kind: 'row', step: 0.7, label: seat === E && swapping ? both('Das hättest du noch bekommen', 'These would have been yours') : both('Im Talon geblieben', 'Left in the talon'), cards: seen.map((c) => show(c, { from: 'talon' })) });
      }
      if (talking && trick.length) zones.push({ id: 'gelegt', kind: 'row', line: 2, label: both('Ausgespielt', 'Led'), cards: trick.map((t) => show(t.card)) }); zones.push({ id: 'stich', kind: 'trick', cards: talking ? [] : trick.map((t) => show(t.card, { by: t.seat })) }); const f = factor(state);
      const seats = hands.map((h, i) => ({ cards: h.length, tricks: state.stiche[i], points: state.stand[i], badges: [...(state.stand[i] || !(swapping || talking) ? [{ text: pkt(state.stand[i]), tone: 'green' }] : []), ...(state.gross[i] ? [{ text: state.gross[i] === 'repique' ? 'Repique' : 'Pique', tone: 'gold' }] : []), ...(state.tausch[i] != null && swapping ? [{ text: state.tausch[i] ? both(`${state.tausch[i]} getauscht`, `${state.tausch[i]} exchanged`) : both('nichts getauscht', 'kept all'), tone: 'muted' }] : [])] }));
      const facts = []; const me = seat < 0 ? 0 : seat; if (state.trumpf) facts.push({ label: both('Trumpf', 'Trumps'), value: both(SUIT[state.trumpf].de, Cap(SUIT[state.trumpf].en)), icon: state.trumpf }); if (f > 1 && !over) facts.push({ label: both('Diese Runde', 'This deal'), value: both('zählt doppelt', 'counts double') });
      if (['spiel', 'stich'].includes(phase)) { facts.push({ label: both('Stiche', 'Tricks'), value: `${state.stiche[me]} : ${state.stiche[1 - me]}` }); const sum = (i) => kit.sum(state.posten.filter((x) => x.seat === i && x.art in RANG), (x) => x.p); facts.push({ label: both('Ansagen', 'Declared'), value: `${sum(me)} : ${sum(1 - me)}`, log: true }); }
      const at = (i) => state.sum[i] + f * state.stand[i]; const line = state.grenze || 100; const max = Math.max(line * 1.6, at(0), at(1)); const log = talk(state, seat);
      const why = {}; if (seat >= 0 && seat === state.turn) { if (phase === 'tauschen' && wahl.length >= most(state, seat)) { for (const c of hands[seat]) if (!wahl.includes(c)) why[c] = both(`Mehr als ${most(state, seat)} gehen nicht. Tipp erst eine davon wieder an`, `You cannot exchange more than ${most(state, seat)}. Tap one of them again first`); } else if (phase === 'spiel' && trick.length) { const ok = playable(state, seat); const led = SUIT[suit(trick[0].card)]; for (const c of hands[seat]) if (!ok.includes(c)) why[c] = both(`Du musst ${led.de} bedienen`, `You must follow ${led.en}`); } }
      return {
        phase: phase === 'spiel' || phase === 'stich' ? 'play' : swapping ? 'tauschen' : phase, prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, dealer: state.dealer, round: roundName(state), ...(log ? { log } : {}), ...(Object.keys(why).length ? { why } : {}),
        ...(state.ziel ? { track: { goal: state.ziel, pegs: [0, 1].map((i) => ({ seat: i, at: Math.min(state.ziel, at(i)), back: Math.min(state.ziel, state.sum[i] + state.zurueck[i]), tone: i ? 'blue' : 'red' })), ...(state.doppelt ? { marks: [{ at: 50, text: both('Darunter zählt die Niederlage doppelt', 'Losing below this counts double') }] } : {}) } } : { meters: [me, 1 - me].map((i) => ({ label: both('Partie', 'Match'), value: at(i), max, ...(state.grenze ? { goal: state.grenze } : {}), seat: i })) }),
        ...(state.last ? { lastTrick: { winner: state.last.winner, cards: state.last.cards.map((t) => show(t.card, { by: t.seat })) } } : {}),
      };
    },

    result,

    /** Spielhilfe „Foul“: Eine falsche Karte beendet die Runde. Die eigenen Punkte verfallen, der andere bekommt 40 für alle Stiche dazu. */
    foul(state, seat) { if (state.phase === 'spiel') { state.foul = seat; state.phase = 'ende'; state.turn = null; } },

    /** Mischt neu, was seat nicht wissen kann: fremde Hand, fremde weggelegte Karten und den verdeckten Rest des Talons. */
    determinize(state, seat, rng) {
      const x = clone(state); if (state.phase === 'ende') return x; const o = 1 - seat; if (state.turn === o) x.wahl = []; x.still[o] = []; x.neu[o] = []; if (state.phase === 'melden' && state.turn === o) x.menue = false;
      const sure = state.hands[o].filter((c) => state.bekannt[o].includes(c)); const fixed = (c) => c === state.karte || state.gesehen[seat].includes(c); const pool = [...state.hands[o].filter((c) => !sure.includes(c)), ...state.weg[o], ...state.talon.filter((c) => !fixed(c))]; const need = state.hands[o].length - sure.length; const none = state.voids[o]; let best = null;
      for (let k = 0; k < 30; k++) {
        const cards = kit.shuffle(pool, rng); const hand = sure.slice(); const rest = []; for (const c of cards) if (hand.length < need + sure.length && !none[suit(c)]) hand.push(c); else rest.push(c); while (hand.length < need + sure.length) hand.push(rest.pop());
        const away = rest.splice(0, state.weg[o].length); const n = clash(state, o, [...hand, ...state.gespielt[o]], away); if (!best || n < best.n) best = { n, hand, away, rest }; if (!n) break;
      }
      x.hands[o] = sorted(best.hand); x.weg[o] = best.away; x.talon = state.talon.map((c) => (fixed(c) ? c : best.rest.pop())); if (state.blatt[o].length) x.blatt[o] = sorted([...best.hand, ...state.gespielt[o]]); return x;
    },
  };
};
