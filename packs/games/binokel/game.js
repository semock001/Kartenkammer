/*
 * Binokel, das württembergische Spiel mit doppeltem Blatt: zu dritt jeder für sich, zu viert als Kreuzbinokel in
 * zwei Paaren (oder der Geber setzt aus), zu zweit liegt ein drittes Blatt verdeckt daneben.
 *
 * state.phase:  reizen   → reihum bieten oder „weg“ (neu: alle weg, es wird neu gegeben)
 *               dabb     → der Dabb liegt offen, dann nimmt ihn der Spieler auf (automatisch)
 *               druecken → der Spieler legt so viele Karten weg, wie im Dabb waren
 *               ansage   → er nennt Trumpf, oder Durch oder Untendurch
 *               frage    → nur mit der Hausregel „Abgehen vor dem Melden“
 *               melden   → jeder bestätigt seine Meldung · zeigen → alle sehen sie, der Spieler darf abgehen
 *               play     → Stiche · end
 *
 * state.boss ist der Spieler (Höchstbietende), state.act sind die Sitze, die in den Stichen mitspielen.
 * state.dabb merkt sich die Karten des Dabbs, solange der ganze Tisch sie kennt. state.weg ist gedrückt und geheim.
 * findMelds() ist das Herzstück beim Melden, account() bei der Abrechnung.
 */
export default (kit) => {
  const { suit, rank, face, show, hide, sum, clone, SUIT_NAMES } = kit;
  const SUITS = ['C', 'S', 'H', 'D'];
  const POWER = { 7: 0, J: 1, Q: 2, K: 3, T: 4, A: 5 };
  const EYES = { deutsch: { A: 11, T: 10, K: 4, Q: 3, J: 2, 7: 0 }, einfach: { A: 10, T: 10, K: 5, Q: 5, J: 0, 7: 0 } };
  /** Karten je Hand und im Dabb, nach Blatt und Zahl der Hände. Zu zweit gilt die Zeile für drei. */
  const SIZES = { 40: { 3: { normal: [12, 4], gross: [11, 7] }, 4: { normal: [9, 4], gross: [8, 8] } }, 48: { 3: { normal: [15, 3], gross: [14, 6] }, 4: { normal: [11, 4], gross: [10, 8] } } };
  const FOURS = { A: 100, K: 80, Q: 60, J: 40 };
  const STEPS = 20;                                                // so viele Gebote stehen höchstens zur Wahl
  const lower = (text) => text.toLowerCase();
  const s = (i) => `{s${i}}`;
  const deckOf = (opt) => kit.buildDeck({ suits: SUITS, ranks: opt.blatt === 48 ? ['7', 'J', 'Q', 'K', 'T', 'A'] : ['J', 'Q', 'K', 'T', 'A'], copies: 2 });
  const eye = (state, card) => EYES[state.opt.augen][rank(card)];

  /* ------------------------------------------------------------ Meldungen */
  const PLURAL = { A: ['Asse', 'aces'], K: ['Könige', 'kings'], Q: ['Damen', 'queens'], J: ['Buben', 'jacks'] };
  function meldName(m) {
    if (m.art === 'familie') return { de: `Familie in ${SUIT_NAMES[m.farbe].de}`, en: `Family in ${lower(SUIT_NAMES[m.farbe].en)}` };
    if (m.art === 'paar') return { de: `Paar in ${SUIT_NAMES[m.farbe].de}`, en: `Pair in ${lower(SUIT_NAMES[m.farbe].en)}` };
    if (m.art === 'vier') return { de: `Vier ${PLURAL[m.rang][0]}`, en: `Four ${PLURAL[m.rang][1]}` };
    if (m.art === 'acht') return { de: `Acht ${PLURAL[m.rang][0]}`, en: `Eight ${PLURAL[m.rang][1]}` };
    if (m.art === 'doppel') return { de: 'Doppelter Binokel', en: 'Double Binokel' };
    return m.art === 'rundgang' ? { de: 'Rundgang', en: 'Roundabout' } : { de: 'Binokel', en: 'Binokel' };
  }
  /** Kurz, für die Auslage: Die Farbe sieht man an den Karten. */
  function meldWord(m) {
    if (m.art === 'familie') return { de: 'Familie', en: 'Family' };
    if (m.art === 'paar') return { de: 'Paar', en: 'Pair' };
    return m.art === 'vier' || m.art === 'acht' ? { de: `${m.art === 'vier' ? 4 : 8} ${PLURAL[m.rang][0]}`, en: `${m.art === 'vier' ? 4 : 8} ${PLURAL[m.rang][1]}` } : m.art === 'doppel' ? { de: 'Doppelbinokel', en: 'Double Binokel' } : meldName(m);
  }
  /**
   * Alles, was ein Blatt bei diesem Trumpf zu melden hat: { sum, list: [{ id, art, farbe, rang, wert, cards }] }.
   * Eine Karte darf in mehreren verschiedenen Meldungen stehen. Das Paar einer Familie zählt nicht noch einmal.
   */
  function findMelds(hand, trumpf, opt) {
    const have = {}; for (const c of hand) (have[face(c)] ||= []).push(c);
    const n = (f) => (have[f] ? have[f].length : 0); const list = [];
    const add = (art, key, wert, faces, k) => list.push({ id: key ? `${art}:${key}` : art, art, ...(SUITS.includes(key) ? { farbe: key } : key ? { rang: key } : {}), wert, cards: faces.map(([f, i]) => have[f][i ?? k]) });
    const pairs = {};
    for (const x of SUITS) {
      const all = Math.min(...['A', 'T', 'K', 'Q', 'J'].map((r) => n(x + r))); const fam = opt.familie === 'trumpf' && x !== trumpf ? 0 : all; const two = Math.min(n(`${x}K`), n(`${x}Q`));
      for (let k = 0; k < fam; k++) add('familie', x, x === trumpf ? 150 : 100, ['A', 'T', 'K', 'Q', 'J'].map((r) => [x + r]), k);
      pairs[x] = []; for (let k = opt.familienpaar ? 0 : fam; k < two; k++) pairs[x].push(k);
    }
    const four = {}; for (const r of ['A', 'K', 'Q', 'J']) four[r] = Math.min(...SUITS.map((x) => n(x + r)));
    // In jeder Farbe ein Paar: Das ist zugleich viermal König und viermal Dame und heißt Rundgang.
    const round = SUITS.every((x) => pairs[x].length) && four.K === 1 && four.Q === 1;
    if (round) { add('rundgang', '', 240, SUITS.flatMap((x) => [[`${x}K`, pairs[x][0]], [`${x}Q`, pairs[x][0]]])); four.K = four.Q = 0; }
    for (const x of SUITS) for (const k of round ? pairs[x].slice(1) : pairs[x]) add('paar', x, x === trumpf ? 40 : 20, [[`${x}K`], [`${x}Q`]], k);
    for (const r of ['A', 'K', 'Q', 'J']) {
      if (four[r] === 2) add('acht', r, opt.acht === 'staffel' ? FOURS[r] * 10 : 1000, SUITS.flatMap((x) => [[x + r, 0], [x + r, 1]]));
      else if (four[r]) add('vier', r, FOURS[r], SUITS.map((x) => [x + r]), 0);
    }
    const bin = Math.min(n('SQ'), n('DJ'));
    if (bin === 2) add('doppel', '', opt.doppelbinokel, [['SQ', 0], ['DJ', 0], ['SQ', 1], ['DJ', 1]]); else if (bin) add('binokel', '', 40, [['SQ'], ['DJ']], 0);
    return { sum: sum(list, (m) => m.wert), list: list.sort((a, b) => b.wert - a.wert) };
  }
  const NONE = { sum: 0, list: [] };
  const key = (m) => m.list.map((x) => x.id).join();
  /** Mit welcher Trumpffarbe meldet dieses Blatt am meisten? */
  const bestMeld = (hand, opt) => SUITS.map((x) => ({ farbe: x, sum: findMelds(hand, x, opt).sum, n: hand.filter((c) => suit(c) === x).length })).sort((a, b) => b.sum - a.sum || b.n - a.n)[0];

  /* ------------------------------------------------------------ Stiche */
  const beats = (state, card, over) => (suit(card) === suit(over) ? POWER[rank(card)] > POWER[rank(over)] : suit(card) === state.trumpf);
  const leaderOf = (state, trick) => trick.reduce((a, b) => (beats(state, b.card, a.card) ? b : a));
  /** Karten, die seat jetzt legen darf: bedienen, sonst Trumpf, und dabei überstechen, soweit der Stichzwang es verlangt. */
  function playable(state, seat) {
    const hand = state.hands[seat]; const { trick, trumpf, opt } = state; if (!trick.length) return hand;
    const lead = suit(trick[0].card); const top = leaderOf(state, trick).card; const over = (list) => { const up = list.filter((c) => beats(state, c, top)); return up.length ? up : list; };
    const same = hand.filter((c) => suit(c) === lead);
    if (same.length) return suit(top) === lead && (opt.stichzwang === 'voll' || (opt.stichzwang === 'trumpf' && lead === trumpf)) ? over(same) : same;
    const trumps = hand.filter((c) => suit(c) === trumpf); if (!trumps.length) return hand;
    return opt.stichzwang === 'nein' ? trumps : over(trumps);
  }
  /**
   * Was der Tisch über ein Blatt weiß, weil Bedienen und Überstechen Pflicht sind: höchster Rang, den ein Sitz in
   * jeder Farbe noch haben kann. -1 heißt: Diese Farbe hat er nicht mehr.
   */
  function limits(state) {
    const out = state.hands.map(() => ({ C: 5, S: 5, H: 5, D: 5 })); const { log, trumpf, opt } = state; const n = state.act.length;
    for (let i = 0; i < log.length; i += n) {
      const trick = log.slice(i, i + n); let top = trick[0].card; const lead = suit(top);
      for (const { seat, card } of trick.slice(1)) {
        const l = out[seat]; const x = suit(card); const wins = beats(state, card, top); const cap = (y, p) => { l[y] = Math.min(l[y], p); };
        if (x === lead) { if (!wins && suit(top) === lead && (opt.stichzwang === 'voll' || (opt.stichzwang === 'trumpf' && lead === trumpf))) cap(lead, POWER[rank(top)]); } else {
          cap(lead, -1); if (trumpf && x !== trumpf) cap(trumpf, -1); else if (trumpf && !wins && opt.stichzwang !== 'nein') cap(trumpf, POWER[rank(top)]);
        }
        if (wins) top = card;
      }
    }
    return out;
  }

  /* ------------------------------------------------------------ Abrechnung */
  const same = (state, a, b) => a === b || (!!state.team && state.team[a] === state.team[b]);
  /** Parteien: zu viert im Kreuz zwei Paare, sonst jeder für sich. Die des Spielers steht vorn. */
  function parties(state) {
    const out = []; for (let i = 0; i < state.seats.length; i++) { const x = state.seats[(state.seats.indexOf(state.boss) + i + state.seats.length) % state.seats.length]; if (!out.some((p) => p.includes(x))) out.push(state.seats.filter((y) => same(state, x, y)).sort((a, b) => (b === x) - (a === x))); }
    return out;
  }
  const rounded = (state, x) => (state.opt.runden === 'genau' ? x : Math.floor((x + (state.opt.runden === 'sechs' ? 4 : 5)) / 10) * 10);
  /** Was jede Partei nach dem letzten Stich hat: Meldung, Augen (beim Spieler samt Gedrücktem), gerundet und zusammen. */
  function account(state) {
    return parties(state).map((seats) => {
      const own = seats.includes(state.boss); const tricks = sum(seats, (x) => state.tricks[x]); const meld = sum(seats, (x) => state.melds[x].sum); const weg = own ? sum(state.weg, (c) => eye(state, c)) : 0;
      const eyes = sum(seats, (x) => state.eyes[x]) + weg; const counts = tricks > 0 || !state.opt.nurstich;
      return { seats, own, tricks, meld, counts, weg, eyes, round: rounded(state, eyes), sum: (counts ? meld : 0) + rounded(state, eyes) };
    });
  }
  const names = (seats, word) => seats.map(s).join(word);
  const both = (seats) => ({ de: names(seats, ' und '), en: names(seats, ' and ') });
  const worth = (state) => (state.art === 'durch' ? state.opt.durch : state.opt.untendurch);
  const artName = (state) => (state.art === 'durch' ? { de: 'Durch', en: 'Durch' } : { de: 'Untendurch', en: 'Untendurch' });

  function finalScore(state) {
    const { boss, bid, opt, hands } = state; const points = hands.map(() => 0); const lines = []; const notes = []; let won; let title; const mine = state.seats.filter((x) => same(state, x, boss)); const foes = state.seats.filter((x) => !mine.includes(x));
    const line = (de, en, value) => lines.push({ label: { de, en }, value }); const give = (seats, n) => { for (const x of seats) points[x] = n; }; const lose = bid * (opt.doppelt ? 2 : 1); const me = both(mine);
    const missed = () => (opt.doppelt ? line(`Gebot ${bid} verfehlt, zählt doppelt`, `Bid of ${bid} missed, counts twice`, `−${lose}`) : line(`Gebot ${bid} verfehlt`, `Bid of ${bid} missed`, `−${lose}`));
    if (state.foul !== null) {
      won = !mine.includes(state.foul); const own = sum(mine, (x) => state.melds[x].sum);
      title = { de: `Falsche Karte: ${s(state.foul)}`, en: `Wrong card: ${s(state.foul)}` };
      if (state.art !== 'trumpf') { give(mine, won ? worth(state) : 0 - worth(state)); line(`${artName(state).de}${won ? '' : ' verloren'}`, `${artName(state).en}${won ? '' : ' lost'}`, `${won ? '+' : '−'}${worth(state)}`); } else if (won) {
        const total = Math.max(bid, own + 250); give(mine, total); line(`${me.de}: Meldung`, `${me.en}: meld`, String(own)); line('Alle Stiche gehen an die Spielerseite', 'All tricks go to the declaring side', `+${total - own}`);
      } else { give(mine, 0 - lose); missed(); for (const seats of parties(state).slice(1)) { const m = sum(seats, (x) => state.melds[x].sum); if (m) { give(seats, m); line(`${both(seats).de}: Meldung`, `${both(seats).en}: meld`, `+${m}`); } } }
    } else if (state.art !== 'trumpf') {
      const taken = state.tricks[boss]; const all = state.wins.length; won = state.art === 'durch' ? state.wins.every((x) => x === boss) : taken === 0; const v = worth(state); give(mine, won ? v : 0 - v); const name = artName(state);
      title = won ? { de: `${name.de} geschafft: ${s(boss)}`, en: `${name.en} made by ${s(boss)}` } : { de: `${name.de} verloren im ${all}. Stich`, en: `${name.en} lost in trick ${all}` };
      line(state.art === 'durch' ? 'Jeden Stich machen' : 'Keinen Stich machen', state.art === 'durch' ? 'Win every trick' : 'Win no trick', { de: won ? 'geschafft' : 'verfehlt', en: won ? 'done' : 'failed' }); line(`Wert von ${name.de}`, `Value of ${name.en}`, `${won ? '+' : '−'}${v}`);
    } else if (state.gab) {
      won = false; give(mine, 0 - bid); title = { de: `Abgegangen: ${s(boss)}`, en: `Conceded: ${s(boss)}` }; line(`Gebot ${bid}, einfach verloren`, `Bid of ${bid}, lost once`, `−${bid}`);
      for (const seats of parties(state).slice(1)) { const m = sum(seats, (x) => state.melds[x].sum); const n = both(seats); give(seats, m + opt.abgeld); line(`${n.de}: Meldung ${m}${opt.abgeld ? ` + ${opt.abgeld} fürs Abgehen` : ''}`, `${n.en}: meld ${m}${opt.abgeld ? ` + ${opt.abgeld} for the concession` : ''}`, `+${m + opt.abgeld}`); }
    } else {
      const [own, ...others] = account(state); won = own.sum >= bid; give(own.seats, won ? own.sum : 0 - lose);
      line(own.counts ? `${me.de}: Meldung` : 'Meldung verfällt ohne Stich', own.counts ? `${me.en}: meld` : 'Meld void without a trick', String(own.counts ? own.meld : 0));
      line(own.weg ? `Augen, davon ${own.weg} gedrückt` : 'Augen in den Stichen', own.weg ? `Card points, ${own.weg} of them put aside` : 'Card points in tricks', own.eyes === own.round ? `+${own.eyes}` : { de: `${own.eyes}, also +${own.round}`, en: `${own.eyes}, so +${own.round}` });
      if (won) line(`Zusammen ${own.sum}, geboten ${bid}`, `${own.sum} in all, bid ${bid}`, `+${own.sum}`); else { line('Zusammen', 'Together', String(own.sum)); missed(); }
      for (const p of others) { const n = both(p.seats); give(p.seats, p.sum); line(`${n.de}: ${p.counts ? p.meld : 0} + ${p.round}`, `${n.en}: ${p.counts ? p.meld : 0} + ${p.round}`, `+${p.sum}`); if (!p.counts && p.meld) notes.push({ de: `Ohne Stich zählt die Meldung nicht: ${n.de}.`, en: `Without a trick the meld does not count: ${n.en}.` }); }
      title = won ? { de: `${me.de}: ${own.sum} bei Gebot ${bid}`, en: `${me.en}: ${own.sum} on a bid of ${bid}` } : { de: `${me.de}: nur ${own.sum} statt ${bid}`, en: `${me.en}: only ${own.sum} instead of ${bid}` };
      if (state.blind.length) { const lost = sum(state.blind, (c) => eye(state, c)); notes.push({ de: `Im dritten Blatt lagen noch ${lost} Augen. Die zählen für niemanden.`, en: `The third hand held another ${lost} card points. They count for nobody.` }); }
    }
    const total = points[boss]; const out = { points, winners: won ? mine : foes, title, lines, notes, total: total < 0 ? `−${0 - total}` : String(total), totalSeat: boss };
    if (state.out !== null) out.aside = [state.out];
    const ran = state.foul === null && !state.gab; const list = hands.map((_, x) => (!state.seats.includes(x) ? [] : [   // besondere Erfolge (paket.json, feats)
      x === boss && won && ran && state.art === 'trumpf' && state.melds[x].list.some((m) => m.art === 'familie' && m.farbe === state.trumpf) && 'familie',
      x === boss && won && ran && state.art !== 'trumpf' && 'durch',
      x === boss && won && ran && state.art === 'trumpf' && bid >= 300 && 'hoch',
      !mine.includes(x) && !won && ran && 'gebremst',
      state.foul === null && points[x] > 0 && state.melds[x].list.some((m) => m.art === 'doppel' || m.art === 'acht' || m.art === 'rundgang') && 'gross',
    ].filter(Boolean)));
    if (list.some((l) => l.length)) out.feats = list;
    return out;
  }

  /* ------------------------------------------------------------ Geben und Reizen */
  function deal(state, ctx) {
    const cards = kit.shuffle(deckOf(state.opt), ctx.rng); const { size, seats } = state;
    state.hands = state.hands.map((_, x) => (seats.includes(x) ? cards.splice(0, size) : []));
    state.blind = state.hands.length === 2 ? cards.splice(0, size) : []; state.dabb = cards;
    Object.assign(state, { phase: 'reizen', bids: state.hands.map(() => null), bid: 0, boss: null, turn: state.first, wahl: [], weg: [], fresh: [], sonder: null, art: null, trumpf: null, gab: false });
    state.duell = state.opt.reizart === 'duell' && seats.length > 2 ? { pair: [state.first, after(state, state.first)], rest: seats.slice(2) } : null;
    ctx.emit({ type: 'deal' });
  }
  /** Der Nächste im Uhrzeigersinn unter denen, die mitspielen. */
  const after = (state, seat, list = state.seats) => list[(list.indexOf(seat) + 1) % list.length];
  const nextBid = (state) => (state.bid ? (Math.floor(state.bid / state.opt.schritt) + 1) * state.opt.schritt : state.opt.mindest);
  /** Wer ist nach einem Gebot oder „weg“ von seat dran? null: Das Reizen ist vorbei. */
  function nextBidder(state, seat) {
    const inside = (x) => state.bids[x] !== 'weg';
    if (state.duell) {
      const { pair, rest } = state.duell; const other = pair.find((x) => x !== seat);
      if (inside(seat)) return other !== undefined && inside(other) ? other : null;
      if (rest.length) { const fresh = rest.shift(); state.duell.pair = other !== undefined && inside(other) ? [other, fresh] : [fresh]; return state.duell.pair.length === 1 || state.boss !== null ? fresh : other; }
      return other !== undefined && inside(other) && other !== state.boss ? other : null;
    }
    for (let x = after(state, seat), i = 0; i < state.seats.length; i++, x = after(state, x)) if (inside(x) && x !== state.boss) return x;
    return null;
  }
  function endBidding(state, ctx) {
    if (state.boss === null) {
      if (state.opt.passen === 'neu') { state.phase = 'neu'; return; }
      state.boss = state.opt.passen === 'geber' ? state.seats.at(-1) : state.first; state.bid = state.opt.mindest; state.bids[state.boss] = state.bid;
      ctx.emit({ type: 'say', seat: state.boss, sound: 'announce', text: { de: 'Dann muss ich!', en: 'Then I must!' } });
    }
    state.phase = 'dabb'; state.turn = state.boss; if (state.opt.offen) ctx.emit({ type: 'flip' });
  }

  /* ------------------------------------------------------------ Ansage und Melden */
  const partner = (state, seat) => (state.team ? state.seats.find((x) => x !== seat && state.team[x] === state.team[seat]) : undefined);
  const mayPlay = (state, art) => (art === 'durch' ? state.opt.durch : state.opt.untendurch) >= Math.max(1, state.bid);
  function begin(state, art, trumpf, ctx) {
    Object.assign(state, { art, trumpf, sonder: null }); const name = art === 'trumpf' ? SUIT_NAMES[trumpf] : trumpf ? { de: `Durch mit ${SUIT_NAMES[trumpf].de}`, en: `Durch with ${lower(SUIT_NAMES[trumpf].en)}` } : artName(state);
    ctx.emit({ type: 'say', seat: state.boss, sound: 'announce', text: { de: `${name.de}!`, en: `${name.en}!` } });
    if (art !== 'trumpf') { const mate = partner(state, state.boss); state.act = state.seats.filter((x) => x !== mate); lead(state); return; }   // Durch und Untendurch spielt man allein
    if (state.opt.ab === 'vor') state.phase = 'frage'; else openMelds(state, ctx);
  }
  function openMelds(state, ctx) {
    state.phase = 'melden'; state.melds = state.hands.map((h) => (h.length ? findMelds(h, state.trumpf, state.opt) : NONE)); state.ok = state.melds.map((m) => !m.sum);
    if (state.ok.every(Boolean)) showMelds(state, ctx);
  }
  /** Alles Gemeldete liegt offen. Jetzt liest jeder, und der Spieler entscheidet, ob er spielt. */
  function showMelds(state, ctx) {
    state.phase = 'zeigen'; const some = state.melds.some((m) => m.sum); if (!some) ctx.emit({ type: 'say', seat: state.boss, text: { de: 'Niemand meldet', en: 'Nobody melds' } });
    state.ok = state.hands.map((_, x) => !state.seats.includes(x) || (!some && (x !== state.boss || state.opt.ab !== 'nach')));
    if (state.ok.every(Boolean)) proceed(state);
  }
  function proceed(state) { if (state.gab) state.phase = 'end'; else lead(state); }
  function lead(state) { state.phase = 'play'; state.turn = state.opt.ausspiel === 'vorhand' && state.act.includes(state.first) ? state.first : state.boss; }

  function collect(state, ctx) {
    const { seat } = leaderOf(state, state.trick); const last = state.hands[state.trick[0].seat].length === 0; const gain = sum(state.trick, (x) => eye(state, x.card));
    state.eyes[seat] += gain; state.tricks[seat] += 1; state.wins.push(seat); state.trick = []; state.turn = seat; const trumps = state.art === 'trumpf';
    ctx.emit({ type: 'trick', seat, value: trumps ? gain : 0 });
    const own = () => sum(state.seats.filter((x) => same(state, x, state.boss)), (x) => state.eyes[x] + state.melds[x].sum); const before = own() - (same(state, seat, state.boss) ? gain : 0);
    if (last && trumps && state.opt.letzter) { state.eyes[seat] += 10; ctx.emit({ type: 'bonus', seat, sound: 'last', text: { de: 'Letzter Stich', en: 'Last trick' }, value: 10 }); }
    else if (trumps && before < state.bid && own() >= state.bid) ctx.emit({ type: 'bonus', seat: state.boss, sound: 'done', text: { de: 'Gebot erreicht', en: 'Bid reached' } });
    if (last || (state.art === 'durch' && seat !== state.boss) || (state.art === 'unten' && seat === state.boss)) state.phase = 'end';
  }

  /** Nur für Lernpartien (carry in lektionen.json): gleich beim Ansagen oder bei den Stichen einsteigen. Der Dabb ist dann schon gedrückt. */
  function jump(state, { boss, bid, trumpf }) {
    Object.assign(state, { boss, bid, turn: boss, bids: state.bids.map((_, x) => (x === boss ? bid : 'weg')), weg: state.dabb, phase: 'ansage' });
    if (trumpf) { Object.assign(state, { art: 'trumpf', trumpf, melds: state.hands.map((h) => findMelds(h, trumpf, state.opt)) }); lead(state); }
  }

  /* ------------------------------------------------------------ Texte */
  const word = (x) => SUIT_NAMES[x];
  function prompt(state, seat) {
    const { phase, turn, boss, trick } = state; const mine = turn === seat;
    if (phase === 'neu') return { de: 'Alle sind weg, es wird neu gegeben', en: 'Everyone passed, new deal' };
    if (phase === 'end') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'reizen') return mine ? (state.bid ? { de: `${state.bid} sind geboten. Mehr bieten oder weg?`, en: `The bid is ${state.bid}. Bid more or pass?` } : { de: 'Bieten oder weg?', en: 'Bid or pass?' }) : { de: `${s(turn)} überlegt, ob das Blatt reicht`, en: `${s(turn)} is thinking about a bid` };
    if (phase === 'dabb') return boss === seat ? { de: `Du spielst für ${state.bid} und bekommst den Dabb`, en: `You play for ${state.bid} and get the Dabb` } : { de: `${s(boss)} spielt für ${state.bid} und bekommt den Dabb`, en: `${s(boss)} plays for ${state.bid} and gets the Dabb` };
    if (phase === 'druecken') { if (!mine) return { de: `${s(boss)} drückt ${state.dn} Karten`, en: `${s(boss)} puts ${state.dn} cards aside` }; const n = state.dn - state.wahl.length; return n ? { de: state.wahl.length ? `Noch ${n} ${n === 1 ? 'Karte' : 'Karten'} zum Drücken wählen` : `Wähl ${n} Karten zum Drücken`, en: state.wahl.length ? `Choose ${n} more to put aside` : `Choose ${n} cards to put aside` } : { de: `Diese ${state.dn} Karten drücken?`, en: `Put these ${state.dn} cards aside?` }; }
    if (phase === 'ansage') return mine ? (state.sonder === 'unten' ? { de: 'Untendurch: Du darfst keinen Stich machen', en: 'Untendurch: you must not win a trick' } : state.sonder === 'durch' ? { de: 'Durch: Du musst jeden Stich machen', en: 'Durch: you must win every trick' } : { de: 'Welche Farbe wird Trumpf?', en: 'Which suit is trumps?' }) : { de: `${s(boss)} wählt die Trumpffarbe`, en: `${s(boss)} is choosing trumps` };
    if (phase === 'frage') return mine ? { de: `Spielen oder abgehen? Geboten sind ${state.bid}`, en: `Play or concede? The bid is ${state.bid}` } : { de: `${s(boss)} überlegt, ob ${state.bid} zu schaffen sind`, en: `${s(boss)} wonders whether ${state.bid} can be made` };
    if (phase === 'melden') return seat >= 0 && !state.ok[seat] ? { de: `Du hast ${state.melds[seat].sum} Punkte zu melden`, en: `You have ${state.melds[seat].sum} points to meld` } : { de: 'Die anderen melden noch', en: 'The others are still melding' };
    if (phase === 'zeigen') {
      if (seat < 0 || state.ok[seat]) return { de: 'Die anderen schauen noch', en: 'The others are still looking' };
      if (seat !== boss || state.gab) return state.gab ? { de: `${s(boss)} geht ab. Das wird gemeldet`, en: `${s(boss)} concedes. These are the melds` } : { de: 'Das haben alle gemeldet', en: 'These are all the melds' };
      const rest = state.bid - sum(state.seats.filter((x) => same(state, x, boss)), (x) => state.melds[x].sum); return rest > 0 ? { de: `Aus Stichen fehlen dir noch ${rest}`, en: `You need ${rest} more from tricks` } : { de: 'Jetzt genügt dir ein Stich', en: 'Now a single trick is enough' };
    }
    if (trick.length === state.act.length) { const w = leaderOf(state, trick).seat; return w === seat ? { de: 'Dein Stich!', en: 'Your trick!' } : { de: `Stich für ${s(w)}`, en: `${s(w)} takes the trick` }; }
    if (!mine) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (!trick.length) return { de: 'Du spielst aus', en: 'You lead' };
    const l = word(suit(trick[0].card)); const list = playable(state, seat); const top = leaderOf(state, trick).card; const must = list.length < state.hands[seat].filter((c) => suit(c) === suit(list[0])).length || (list.every((c) => beats(state, c, top)) && state.opt.stichzwang !== 'nein');
    if (suit(list[0]) === suit(trick[0].card)) return must && list.every((c) => beats(state, c, top)) && (state.opt.stichzwang === 'voll' || suit(list[0]) === state.trumpf) ? { de: `Du bist dran: ${l.de} bedienen und überstechen`, en: `Your turn: follow ${lower(l.en)} and beat the trick` } : { de: `Du bist dran: ${l.de} bedienen`, en: `Your turn: follow ${lower(l.en)}` };
    if (state.trumpf && suit(list[0]) === state.trumpf && list.every((c) => suit(c) === state.trumpf)) return suit(top) === state.trumpf && must && list.every((c) => beats(state, c, top)) ? { de: `Du bist dran: Kein ${l.de}, höher trumpfen`, en: `Your turn: no ${lower(l.en)}, play a higher trump` } : { de: `Du bist dran: Kein ${l.de}, also Trumpf`, en: `Your turn: no ${lower(l.en)}, so play a trump` };
    return { de: `Du bist dran: Kein ${l.de}, freie Wahl`, en: `Your turn: no ${lower(l.en)}, play anything` };
  }

  /** Einsteigerhilfe: ein Satz zur Lage. */
  function tip(state, seat) {
    const { phase, trick, opt, boss } = state; const hand = state.hands[seat]; const team = !!state.team;
    if (phase === 'reizen') {
      const b = bestMeld(hand, opt); const w = word(b.farbe); const start = b.sum ? { de: `Mit Trumpf ${w.de} meldest du ${b.sum}.`, en: `With ${lower(w.en)} as trumps you can meld ${b.sum}.` } : { de: 'Zu melden hast du nichts.', en: 'You have nothing to meld.' };
      return team ? { de: `${start.de} Dazu kommen eure Stiche und was dein Partner meldet, oft zusammen 150 bis 200.`, en: `${start.en} Add your side’s tricks and your partner’s melds, often 150 to 200 together.` } : { de: `${start.de} Dazu kommen die Stiche, mit gutem Blatt 100 bis 150 Punkte. So hoch kannst du etwa bieten.`, en: `${start.en} Tricks add 100 to 150 points with a good hand. That is about how high you can bid.` };
    }
    if (phase === 'druecken') { const b = bestMeld(hand.filter((c) => !state.wahl.includes(c)), opt); return { de: `${b.sum ? `So meldest du noch ${b.sum} mit Trumpf ${word(b.farbe).de}.` : 'So hast du nichts zu melden.'} Gedrücktes zählt am Ende für dich, melden kannst du es nicht.`, en: `${b.sum ? `This leaves you ${b.sum} to meld with ${lower(word(b.farbe).en)} as trumps.` : 'This leaves you nothing to meld.'} Cards put aside count for you at the end, but cannot be melded.` }; }
    if (phase === 'ansage') return state.sonder ? { de: `Meldungen zählen dann nicht. Es gibt ${state.sonder === 'durch' ? opt.durch : opt.untendurch} Punkte oder genauso viele minus.`, en: `Melds do not count then. It is ${state.sonder === 'durch' ? opt.durch : opt.untendurch} points, won or lost.` } : { de: 'Die Zahl hinter jeder Farbe ist deine Meldung. Viele hohe Trümpfe sind oft mehr wert als ein kleines Paar.', en: 'The number behind each suit is your meld. Many high trumps are often worth more than a small pair.' };
    if (phase === 'frage' || (phase === 'zeigen' && seat === boss && opt.ab === 'nach' && !state.gab)) return { de: `Abgehen kostet dich ${state.bid}. Wer spielt und das Gebot verfehlt, verliert ${opt.doppelt ? `${state.bid * 2}` : 'genauso viel, aber die Gegner bekommen dann ihre Stiche'}.`, en: `Conceding costs you ${state.bid}. If you play and miss the bid, you lose ${opt.doppelt ? `${state.bid * 2}` : 'just as much'}.` };
    if (phase === 'melden') return { de: 'Der Tisch hat alles für dich gefunden. Eine Karte darf in mehreren verschiedenen Meldungen stehen.', en: 'The table has found everything for you. A card may be part of several different melds.' };
    if (phase === 'zeigen') return opt.nurstich ? { de: 'Merk dir hohe Karten, die du hier siehst. Deine Meldung zählt nur, wenn du mindestens einen Stich machst.', en: 'Remember the high cards you see here. Your meld only counts if you win at least one trick.' } : { de: 'Merk dir hohe Karten, die du hier siehst.', en: 'Remember the high cards you see here.' };
    if (phase !== 'play') return null;
    const mine = same(state, seat, boss); const alone = state.art !== 'trumpf';
    if (alone && state.art === 'unten') return seat === boss ? { de: 'Bleib unter der höchsten Karte. Ein einziger Stich, und das Spiel ist verloren.', en: 'Stay below the highest card. A single trick loses the game.' } : { de: 'Spiel kleine Karten aus, damit der Spieler einen Stich nehmen muss.', en: 'Lead low cards so that the declarer has to take a trick.' };
    if (alone) return seat === boss ? { de: 'Du brauchst jeden Stich. Spiel zuerst Trumpf und deine sicheren Asse.', en: 'You need every trick. Start with trumps and your sure aces.' } : { de: 'Ein einziger Stich genügt, dann ist das Durch verloren. Heb dir deine höchsten Karten auf.', en: 'A single trick breaks the Durch. Hold on to your highest cards.' };
    if (!trick.length) {
      const out = opt.blatt / 4 - state.log.filter((x) => suit(x.card) === state.trumpf).length - hand.filter((c) => suit(c) === state.trumpf).length;
      if (mine && !out) return { de: 'Niemand sonst hat noch Trumpf. Jetzt sind deine hohen Karten sicher.', en: 'Nobody else holds a trump. Your high cards are safe now.' };
      if (mine) return { de: 'Hast du viele Trümpfe, spiel sie zuerst. Dann kann niemand mehr deine Asse stechen.', en: 'With many trumps, lead them first. Then nobody can ruff your aces.' };
      return { de: 'Asse gewinnen früh am sichersten. Später sticht sie jemand mit Trumpf.', en: 'Aces are safest early on. Later somebody will trump them.' };
    }
    const list = playable(state, seat); const top = leaderOf(state, trick); const wins = list.some((c) => beats(state, c, top.card)); const friend = same(state, seat, top.seat) || (!mine && top.seat !== boss);
    if (wins) return opt.stichzwang === 'voll' ? { de: 'Kannst du überstechen, musst du es auch. Von zwei gleichen Karten gewinnt die zuerst gespielte.', en: 'If you can beat the trick, you must. Of two identical cards the first one played wins.' } : { de: 'Von zwei gleichen Karten gewinnt die zuerst gespielte.', en: 'Of two identical cards the first one played wins.' };
    if (list.length < 2) return null;
    return friend ? (team ? { de: 'Der Stich gehört deinem Partner. Gib ihm eine Karte mit vielen Augen.', en: 'Your partner is winning this trick. Give it a card with many points.' } : { de: 'Gewinnen kannst du nicht. Hohe Augen nützen wenigstens dem anderen Gegner des Spielers.', en: 'You cannot win this. Your points at least go to the declarer’s other opponent.' }) : { de: 'Diesen Stich kannst du nicht gewinnen. Gib so wenige Augen her wie möglich.', en: 'You cannot win this trick. Give away as few points as possible.' };
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, id) {
    const [verb, card] = id.split(':'); const { trick, boss } = state;
    if (verb === 'weg') return { de: 'höher ist mit diesem Blatt zu gewagt', en: 'going higher is too risky with this hand' };
    if (verb === 'bid') return { de: 'Meldung und Stiche sollten dafür reichen', en: 'melds and tricks should be enough for that' };
    if (verb === 'wahl') return state.wahl.includes(card) ? { de: 'die behältst du besser', en: 'you had better keep that one' } : { de: eye(state, card) >= 10 ? 'so sind ihre Augen sicher' : 'hier am ehesten entbehrlich', en: eye(state, card) >= 10 ? 'this makes its points safe' : 'the easiest one to spare' };
    if (verb === 'druecken') return { de: 'diese Karten passen', en: 'these are the right cards' };
    if (verb === 'trumpf') return state.sonder ? { de: 'das ist deine längste Farbe', en: 'that is your longest suit' } : { de: 'Meldung und Trümpfe bringen zusammen am meisten', en: 'melds and trumps together are worth most' };
    if (verb === 'ab') return { de: 'das Gebot ist kaum noch zu schaffen', en: 'the bid can hardly be made' };
    if (verb === 'spielen') return state.phase === 'ansage' ? { de: 'dein Blatt passt dafür', en: 'your hand is right for it' } : { de: 'das Gebot ist gut zu schaffen', en: 'the bid can be made' };
    if (verb !== 'play') return null;
    const list = playable(state, seat); if (list.length === 1) return { de: 'etwas anderes darfst du nicht spielen', en: 'nothing else is allowed' };
    const gone = [...state.log.map((x) => x.card), ...state.hands[seat]]; const higher = deckOf(state.opt).some((c) => !gone.includes(c) && suit(c) === suit(card) && POWER[rank(c)] > POWER[rank(card)]);
    if (state.art === 'unten') return seat === boss ? { de: 'damit bleibst du am ehesten unten', en: 'this is your best chance to stay low' } : { de: 'so gerät der Spieler am ehesten in Not', en: 'this puts the declarer under pressure' };
    if (!trick.length) {
      if (suit(card) === state.trumpf) return higher ? { de: 'so ziehst du Trumpf', en: 'this draws trumps' } : { de: 'dieser Trumpf ist der höchste', en: 'this is the highest trump left' };
      return !higher ? { de: 'in dieser Farbe ist nichts Höheres mehr da', en: 'nothing higher is left in this suit' } : eye(state, card) < 5 ? { de: 'dabei verlierst du wenig', en: 'you risk little with it' } : { de: 'hier hat sie die beste Chance', en: 'this is its best chance' };
    }
    const top = leaderOf(state, trick); const pot = sum(trick, (x) => eye(state, x.card)) + eye(state, card);
    if (beats(state, card, top.card)) return trick.length === state.act.length - 1 ? { de: `damit holst du ${pot} Augen`, en: `this wins ${pot} card points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
    return same(state, seat, top.seat) ? { de: 'so bekommt dein Partner die Augen', en: 'this gives the points to your partner' } : eye(state, card) < 5 ? { de: 'so gibst du wenig her', en: 'this gives little away' } : { de: 'deine anderen Karten sind wertvoller', en: 'your other cards are worth more' };
  }

  /** Trumpf zuerst, dann die Farben abwechselnd schwarz und rot, je Farbe von oben nach unten. */
  function sortHand(hand, trumpf) {
    const by = (x) => hand.filter((c) => suit(c) === x).sort((a, b) => POWER[rank(b)] - POWER[rank(a)] || (a < b ? -1 : 1));
    const order = trumpf ? { C: 'CHSD', S: 'SHCD', H: 'HCDS', D: 'DCHS' }[trumpf] : 'CHSD'; return [...order].flatMap(by);
  }

  /* ------------------------------------------------------------ Verdecktes neu verteilen */
  /** Karten, die alle auf der Hand von x kennen, weil sie gemeldet wurden. */
  const shownBy = (state, x) => (state.phase === 'zeigen' || state.phase === 'play' || (state.phase === 'melden' && state.ok[x]) ? state.melds[x].list.flatMap((m) => m.cards) : []);
  function redeal(state, seat, rng) {
    const x = clone(state); const { phase, boss } = x; if (phase === 'end' || seat < 0) return x;
    const early = phase === 'reizen' || phase === 'neu'; const limit = limits(x); if (seat !== boss) { x.wahl = []; x.fresh = []; x.sonder = null; }
    // Fächer mit verdeckten Karten: fremde Hände, Dabb, Gedrücktes, das dritte Blatt zu zweit
    const boxes = {}; x.hands.forEach((h, o) => { if (o !== seat && h.length) boxes[o] = h; }); if (x.blind.length) boxes.blind = x.blind; if (early || (phase === 'dabb' && !x.opt.offen)) boxes.dabb = x.dabb; if (x.weg.length && seat !== boss) boxes.weg = x.weg;
    const open = !early && phase !== 'dabb' && x.opt.offen && seat !== boss ? new Set(x.dabb) : new Set();         // offener Dabb: beim Spieler auf der Hand oder gedrückt
    const ids = Object.keys(boxes); const room = {}; const fixed = {}; const pool = [];
    for (const b of ids) { const known = b.length === 1 ? new Set(shownBy(x, Number(b))) : new Set(); fixed[b] = boxes[b].filter((c) => known.has(c)); room[b] = boxes[b].length; pool.push(...boxes[b].filter((c) => !known.has(c))); }
    const allowed = (c, b) => (b.length === 1 ? POWER[rank(c)] <= limit[b][suit(c)] : true) && (!open.has(c) || b === String(boss) || b === 'weg');
    const homes = new Map(pool.map((c) => [c, ids.filter((b) => allowed(c, b))])); let out = null;
    const attempt = () => {
      const got = {}; for (const b of ids) got[b] = fixed[b].slice(); const keep = new Set(Object.values(fixed).flat());
      const place = (c, seen) => {
        const list = homes.get(c); let free = 0; for (const b of list) free += room[b] - got[b].length;
        if (free > 0) { let y = rng() * free; for (const b of list) { y -= room[b] - got[b].length; if (y < 0) { got[b].push(c); return true; } } }
        for (const b of list) if (!seen.includes(b)) for (let k = 0; k < got[b].length; k++) { const d = got[b][k]; if (keep.has(d) || !homes.get(d).some((q) => q !== b)) continue; got[b].splice(k, 1); got[b].push(c); if (place(d, [...seen, b])) return true; got[b].splice(got[b].indexOf(c), 1); got[b].splice(k, 0, d); }
        return false;
      };
      return kit.shuffle(pool, rng).sort((a, b) => homes.get(a).length - homes.get(b).length).every((c) => place(c, [])) ? got : null;
    };
    for (let i = 0; i < 12 && !out; i++) out = attempt();
    if (!out) { x.loose = true; const mixed = kit.shuffle(pool, rng); out = {}; for (const b of ids) out[b] = [...fixed[b], ...mixed.splice(0, room[b] - fixed[b].length)]; }   // kommt nicht vor, solange die Annahmen stimmen
    // Wer etwas nicht gemeldet hat, hatte es nicht: so lange tauschen, bis die Meldungen passen
    if (x.art === 'trumpf' && ['melden', 'zeigen', 'play'].includes(phase)) {
      const was = {}; for (const { seat: o, card } of x.log) (was[o] ||= []).push(card); const seats = ids.filter((b) => b.length === 1);
      const now = (b) => findMelds([...out[b], ...(was[b] || [])], x.trumpf, x.opt); const open2 = (b) => phase !== 'melden' || x.ok[b];
      const wrong = (b) => { const m = now(b); return open2(b) ? (key(m) === key(state.melds[b]) ? null : m) : m.sum ? null : m; };
      for (let i = 0; i < 80; i++) {
        const b = seats.find(wrong); if (b === undefined) break; const m = wrong(b); const extra = m.list.filter((q) => !state.melds[b].list.some((r) => r.id === q.id)).flatMap((q) => q.cards).filter((c) => out[b].includes(c) && !fixed[b].includes(c));
        const from = extra.length ? extra : out[b].filter((c) => !fixed[b].includes(c)); if (!from.length) break; const c = from[Math.floor(rng() * from.length)];
        const swaps = ids.filter((q) => q !== b && homes.get(c).includes(q)).flatMap((q) => out[q].filter((d) => !fixed[q].includes(d) && homes.get(d).includes(b) && face(d) !== face(c)).map((d) => [q, d])); if (!swaps.length) continue;
        const [q, d] = swaps[Math.floor(rng() * swaps.length)]; out[b][out[b].indexOf(c)] = d; out[q][out[q].indexOf(d)] = c;
      }
      if (phase === 'melden') for (const b of seats) if (!x.ok[b]) { const m = now(b); if (m.sum) x.melds[b] = m; }
    }
    for (const b of ids) { if (b.length === 1) x.hands[b] = out[b]; else x[b] = out[b]; }
    return x;
  }

  return {
    /* Für ai.js und die Tests */
    findMelds, meldName, account, limits, playable, parties, SIZES,

    setup(ctx) {
      const n = ctx.players; const o = ctx.options; const cross = n === 4 && o.vier !== 'aussetzen'; const out = n === 4 && !cross ? ctx.dealer : null;
      const seats = Array.from({ length: n }, (_, i) => (ctx.dealer + 1 + i) % n).filter((x) => x !== out); const [size, dn] = SIZES[o.blatt][cross ? 4 : 3][o.dabb];
      const { ziel, vier, rounds, ...opt } = o;
      const state = {
        phase: 'reizen', opt, team: cross ? [0, 1, 0, 1] : null, out, seats, act: seats, first: seats[0], size, dn, hands: Array.from({ length: n }, () => []),
        blind: [], dabb: [], melds: Array.from({ length: n }, () => ({ sum: 0, list: [] })), ok: Array(n).fill(false), trick: [], log: [], wins: [], eyes: Array(n).fill(0), tricks: Array(n).fill(0), foul: null, sum: ctx.totals, goal: ctx.goal,
      };
      deal(state, ctx); if (ctx.carry?.boss != null) jump(state, ctx.carry); return state;
    },

    turn(state) {
      if (state.phase === 'melden' || state.phase === 'zeigen') return state.ok.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
      return ['reizen', 'druecken', 'ansage', 'frage'].includes(state.phase) || (state.phase === 'play' && state.trick.length < state.act.length) ? state.turn : null;
    },

    auto(state) {
      if (state.phase === 'neu') return { id: 'neu', delay: 2200 };
      if (state.phase === 'dabb') return { id: 'aufnehmen', delay: state.opt.offen ? 3000 : 900 };
      if (state.phase !== 'play') return null;
      if (state.trick.length === state.act.length) return { id: 'einsammeln', delay: 1200 };
      return state.act.every((x) => state.hands[x].length < 2) ? { id: 'letzte', delay: 700 } : null;                 // im letzten Stich hat niemand mehr eine Wahl
    },

    legal(state, seat) {
      const { phase, opt } = state; const mine = seat === state.turn;
      if (phase === 'melden') return state.ok[seat] === false ? [{ id: 'melden', label: { de: `${state.melds[seat].sum} melden`, en: `Meld ${state.melds[seat].sum}` }, tone: 'gold', pace: 0.8 }] : [];
      const give = { id: 'ab', label: { de: 'Abgehen', en: 'Concede' }, tone: 'red', quiet: true, confirm: { de: `Du verlierst dein Gebot, also ${state.bid} Punkte. Die Gegner bekommen ihre Meldungen${opt.abgeld ? ` und ${opt.abgeld} Punkte dazu` : ''}.`, en: `You lose your bid of ${state.bid} points. The opponents score their melds${opt.abgeld ? ` and ${opt.abgeld} points more` : ''}.` } };
      if (phase === 'zeigen') { if (state.ok[seat] !== false) return []; return seat === state.boss && !state.gab ? [{ id: 'spielen', label: { de: 'Spielen', en: 'Play' }, tone: 'gold' }, ...(opt.ab === 'nach' ? [give] : [])] : [{ id: 'weiter', label: { de: 'Weiter', en: 'Continue' }, tone: 'gold', pace: 0.3 }]; }
      if (!mine) return [];
      if (phase === 'frage') return [{ id: 'spielen', label: { de: 'Spielen und melden', en: 'Play and meld' }, tone: 'gold' }, give];
      if (phase === 'reizen') {
        const from = nextBid(state); const list = [{ id: 'weg', label: { de: 'Weg', en: 'Pass' }, tone: 'muted', pace: 0.7 }];
        for (let i = 0; i < STEPS; i++) { const v = from + i * opt.schritt; list.push({ id: `bid:${v}`, label: { de: `${v} bieten`, en: `Bid ${v}` }, tone: 'gold', scale: 'gebot', value: v, ...(i ? {} : { start: true }) }); }
        return list;
      }
      if (phase === 'druecken') return [...state.hands[seat].filter((card) => state.wahl.length < state.dn || state.wahl.includes(card)).map((card) => ({ id: `wahl:${card}`, card, selected: state.wahl.includes(card) })), ...(state.wahl.length === state.dn ? [{ id: 'druecken', label: { de: 'Drücken', en: 'Put aside' }, tone: 'gold' }] : [])];
      if (phase === 'ansage') {
        const out = []; const special = state.sonder; const free = special === 'unten' || (special === 'durch' && opt.durchtrumpf === 'ohne');
        if (!free) for (const x of SUITS) { const m = special ? 0 : findMelds(state.hands[seat], x, opt).sum; out.push({ id: `trumpf:${x}`, label: special ? SUIT_NAMES[x] : { de: `${SUIT_NAMES[x].de} ${m}`, en: `${SUIT_NAMES[x].en} ${m}` }, icon: x, group: special ? { de: 'Durch mit Trumpf', en: 'Durch with trumps' } : { de: 'Trumpf und Meldung', en: 'Trumps and meld' } }); }
        else out.push({ id: 'spielen', label: special === 'unten' ? { de: 'Untendurch spielen', en: 'Play Untendurch' } : { de: 'Durch spielen', en: 'Play Durch' }, tone: 'gold' });
        if (mayPlay(state, 'durch') && special !== 'unten') out.push({ id: 'durch', label: { de: 'Durch', en: 'Durch' }, tone: 'blue', selected: special === 'durch' });
        if (mayPlay(state, 'unten') && special !== 'durch') out.push({ id: 'unten', label: { de: 'Untendurch', en: 'Untendurch' }, tone: 'blue', selected: special === 'unten' });
        if (!special) out.push({ id: 'zurueck', label: { de: 'Anders drücken', en: 'Change cards' }, tone: 'muted' });
        return out;
      }
      return phase === 'play' && state.trick.length < state.act.length ? playable(state, seat).map((card) => ({ id: `play:${card}`, card })) : [];
    },

    /** Ohne Spielhilfe steht „Drücken“ auch da, wenn die Zahl nicht stimmt. */
    tempting(state, seat) {
      return state.phase === 'druecken' && seat === state.turn && state.wahl.length && state.wahl.length < state.dn ? [{ id: 'druecken', label: { de: 'Drücken', en: 'Put aside' }, tone: 'gold', why: { de: `Es müssen genau ${state.dn} Karten sein`, en: `It has to be exactly ${state.dn} cards` } }] : [];
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':');
      if (verb === 'neu') { deal(state, ctx); return; }
      if (verb === 'weg' || verb === 'bid') {
        if (verb === 'weg') state.bids[seat] = 'weg'; else { state.bid = Number(arg); state.bids[seat] = state.bid; state.boss = seat; }
        ctx.emit({ type: 'say', seat, sound: verb === 'weg' ? 'pass' : 'bid', text: verb === 'weg' ? { de: 'Weg!', en: 'Pass!' } : { de: `${arg}!`, en: `${arg}!` } });
        const next = nextBidder(state, seat); if (next === null) endBidding(state, ctx); else state.turn = next; return;
      }
      if (verb === 'aufnehmen') { state.fresh = state.dabb.slice(); state.hands[state.boss].push(...state.dabb); if (!state.opt.offen) state.dabb = []; state.phase = 'druecken'; return; }
      if (verb === 'wahl') { state.wahl = state.wahl.includes(arg) ? state.wahl.filter((c) => c !== arg) : [...state.wahl, arg]; return; }
      if (verb === 'druecken') { state.weg = state.wahl; state.wahl = []; state.hands[seat] = state.hands[seat].filter((c) => !state.weg.includes(c)); state.phase = 'ansage'; return; }
      if (verb === 'zurueck') { state.hands[seat].push(...state.weg); state.wahl = state.weg; state.weg = []; state.phase = 'druecken'; return; }
      if (verb === 'durch' || verb === 'unten') { state.sonder = state.sonder === verb ? null : verb; return; }
      if (verb === 'trumpf') { state.fresh = []; begin(state, state.sonder ? 'durch' : 'trumpf', arg, ctx); return; }
      if (verb === 'spielen' && state.phase === 'ansage') { state.fresh = []; begin(state, state.sonder, null, ctx); return; }
      if (verb === 'ab') {
        state.gab = true; ctx.emit({ type: 'say', seat, sound: 'bust', text: { de: 'Ich gehe ab', en: 'I concede' } });
        if (state.phase === 'frage') openMelds(state, ctx); else state.phase = 'end'; return;
      }
      if (state.phase === 'frage') { openMelds(state, ctx); return; }
      if (verb === 'melden') { state.ok[seat] = true; ctx.emit({ type: 'say', seat, sound: 'meld', text: { de: `Ich melde ${state.melds[seat].sum}`, en: `I meld ${state.melds[seat].sum}` } }); if (state.ok.every(Boolean)) showMelds(state, ctx); return; }
      if (verb === 'weiter' || verb === 'spielen') { state.ok[seat] = true; if (state.ok.every(Boolean)) proceed(state); return; }
      if (verb === 'einsammeln') { collect(state, ctx); return; }
      const who = verb === 'letzte' ? state.turn : seat; const card = verb === 'letzte' ? state.hands[who][0] : arg;
      state.hands[who] = state.hands[who].filter((c) => c !== card); state.trick.push({ seat: who, card }); state.log.push({ seat: who, card }); state.turn = after(state, who, state.act);
    },

    /** Falsche Karte bei der Spielhilfe „Foul“: Das Spiel ist für die Seite des Fehlers verloren. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'end'; } },

    explain,
    result: (state) => (state.phase === 'end' ? finalScore(state) : null),

    view(state, seat) {
      const { phase, boss, trumpf, opt, trick, melds } = state; const turn = this.turn(state); const mine = seat >= 0 && (Array.isArray(turn) ? turn.includes(seat) : turn === seat) && !this.auto(state); const own = seat >= 0 ? state.hands[seat] : [];
      /* Farbige Striche zeigen, was zusammengehört, solange es ums Melden geht. */
      const sets = {}; if (seat >= 0 && (phase === 'frage' || phase === 'melden')) (phase === 'frage' ? findMelds(own, trumpf, opt) : melds[seat]).list.forEach((m, i) => { for (const c of m.cards) sets[c] ??= i % 4 + 1; });
      const card = (c) => show(c, { ...(sets[c] ? { set: sets[c] } : {}), ...(seat === boss && phase === 'druecken' && state.fresh.includes(c) ? { mark: { de: 'neu', en: 'new' }, from: 'dabb' } : {}) });
      const zones = state.hands.map((h, x) => ({ id: `hand${x}`, kind: 'hand', owner: x, cards: x === seat ? sortHand(h, trumpf).map(card) : hide(h.length, `h${x}-`) }));
      // Der offene Dabb bleibt als Bild liegen, solange der Spieler überlegt. Seine Karten sind da längst auf der Hand.
      const picture = opt.offen && (phase === 'dabb' || ((phase === 'druecken' || phase === 'ansage') && seat !== boss)); if (picture || phase === 'dabb' || phase === 'reizen') zones.push({ id: 'dabb', kind: 'row', label: { de: 'Dabb', en: 'Dabb' }, cards: picture ? sortHand(state.dabb, null).map((c, i) => ({ id: `dabb.${i}`, face: face(c) })) : hide(state.dabb.length, 'dabb') });
      if (phase === 'ansage' && seat === boss) zones.push({ id: 'weg', kind: 'row', label: { de: 'Gedrückt', en: 'Put aside' }, cards: sortHand(state.weg, null).map((c) => show(c)) });
      if (phase === 'melden' || phase === 'zeigen') state.seats.forEach((x) => {
        if (!melds[x].sum || !(x === seat || phase === 'zeigen' || state.ok[x])) return; const label = x === seat ? { de: `Du meldest ${melds[x].sum}`, en: `You meld ${melds[x].sum}` } : { de: `${s(x)}: ${melds[x].sum}`, en: `${s(x)}: ${melds[x].sum}` };
        melds[x].list.forEach((m, i) => zones.push({ id: `meld${x}-${i}`, kind: 'row', band: { id: `m${x}`, mine: x === seat || (!!state.team && seat >= 0 && same(state, x, seat)), fan: true, label }, label: { de: `${meldWord(m).de} ${m.wert}`, en: `${meldWord(m).en} ${m.wert}` }, cards: sortMeld(m).map((c, j) => ({ id: `m${x}.${i}.${j}`, face: face(c), from: `hand${x}` })) }));
      });
      if (phase === 'play' || phase === 'end') zones.push({ id: 'trick', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });

      const said = phase === 'play' || phase === 'end'; const mates = (x) => boss !== null && same(state, x, boss);
      const seats = state.hands.map((h, x) => {
        const badges = [];
        if (x === state.out) badges.push({ text: { de: 'setzt aus', en: 'sits out' }, tone: 'muted' });
        else if (phase === 'reizen' || phase === 'neu') { if (state.bids[x] !== null) badges.push(state.bids[x] === 'weg' ? { text: { de: 'weg', en: 'passed' }, tone: 'muted' } : { text: { de: String(state.bids[x]), en: String(state.bids[x]) }, tone: x === boss ? 'gold' : 'blue' }); } else {
          if (x === boss) badges.push({ text: { de: 'Spieler', en: 'Declarer' }, tone: 'gold' }); else if (state.team && (seat < 0 ? mates(x) : same(state, x, seat) && x !== seat)) badges.push({ text: !state.act.includes(x) ? { de: 'setzt aus', en: 'sits out' } : { de: 'Partner', en: 'Partner' }, tone: 'blue' });
          if (said && melds[x].sum && !(phase === 'play' && x === boss)) badges.push({ text: { de: `Meldung ${melds[x].sum}`, en: `Meld ${melds[x].sum}` }, tone: 'green' });
        }
        return { cards: h.length, tricks: state.tricks[x], points: state.eyes[x], badges };
      });

      const facts = [];
      if (phase === 'reizen' || phase === 'neu') {
        facts.push({ label: state.bid ? { de: 'Höchstes Gebot', en: 'Highest bid' } : { de: 'Los geht es bei', en: 'Bidding starts at' }, value: String(state.bid || opt.mindest) }); if (boss !== null) facts.push({ label: { de: 'geboten von', en: 'bid by' }, seat: boss });
      } else {
        if (state.art && state.art !== 'trumpf') facts.push({ label: { de: 'Spiel', en: 'Game' }, value: artName(state) });
        if (trumpf) facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, value: word(trumpf), icon: trumpf });
        facts.push(...(state.art && state.art !== 'trumpf' ? [{ label: { de: 'Wert', en: 'Value' }, value: String(worth(state)) }] : [{ label: { de: 'Gebot', en: 'Bid' }, value: String(state.bid) }]), { label: { de: 'Spieler', en: 'Declarer' }, seat: boss });
      }

      /* Meldung und Augen aus den Stichen. Gedrücktes kennt nur der Spieler. */
      let meters = [];
      if (phase === 'play' && state.art === 'trumpf') {
        const list = parties(state).map((seats2) => { const weg = seats2.includes(boss) && seat === boss ? sum(state.weg, (c) => eye(state, c)) : 0; return { seats: seats2, value: sum(seats2, (x) => melds[x].sum + state.eyes[x]) + weg }; }); const max = Math.max(state.bid + 50, 250, ...list.map((p) => p.value));
        meters = list.map((p, i) => ({ value: p.value, max, ...(i ? {} : { goal: state.bid }), ...(state.team ? { mine: p.seats.includes(seat), label: seat >= 0 ? (p.seats.includes(seat) ? { de: 'Ihr', en: 'Your side' } : { de: 'Gegner', en: 'Opponents' }) : both(p.seats) } : { seat: p.seats[0], label: { de: 'Punkte', en: 'Points' } }) }));
      }

      let why; if (mine && phase === 'druecken' && state.wahl.length === state.dn) why = Object.fromEntries(own.filter((c) => !state.wahl.includes(c)).map((c) => [c, { de: 'Tipp erst eine gewählte Karte an, um sie zu behalten', en: 'Tap a chosen card first to keep it' }]));
      if (mine && phase === 'play' && trick.length) {
        const may = playable(state, seat); const l = suit(trick[0].card); const has = own.some((c) => suit(c) === l); why = {};
        for (const c of own) if (!may.includes(c)) why[c] = has && suit(c) !== l ? { de: `Du musst ${word(l).de} bedienen`, en: `You must follow ${lower(word(l).en)}` } : !has && suit(c) !== trumpf ? { de: `Ohne ${word(l).de} musst du Trumpf spielen`, en: `Without ${lower(word(l).en)} you must play a trump` } : { de: 'Du kannst überstechen, also musst du es auch', en: 'You can beat the trick, so you must' };
      }
      const n = state.wins.length; const k = state.act.length; const idle = seat >= 0 && ((phase !== 'end' && seat === state.out) || (phase === 'play' && !state.act.includes(seat)));
      return {
        phase, prompt: prompt(state, seat), tip: mine ? tip(state, seat) : null, seats, zones, facts, meters, ...(why ? { why } : {}), ...(idle ? { idle: true } : {}),
        lastTrick: n ? { winner: state.wins[n - 1], cards: state.log.slice((n - 1) * k, n * k).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    determinize: redeal,
  };

  function sortMeld(m) { return m.art === 'familie' ? m.cards : m.cards.slice().sort((a, b) => POWER[rank(b)] - POWER[rank(a)] || 0); }
};
