/*
 * Französisches Tarot nach den Regeln des französischen Verbands, zu dritt, zu viert und zu fünft (mit gerufenem König),
 * dazu die verbreiteten Hausregeln als Optionen.
 *
 * state.phase:  sec      → nur Hausregel: Wer das Petit blank hat, entscheidet, ob neu gegeben wird
 *               bieten   → reihum ein Gebot
 *               neu      → alle haben gepasst oder jemand hat das Petit blank: Der Nächste gibt (automatisch)
 *               ruf      → zu fünft: Der Spieler ruft einen König
 *               hund     → der Hund liegt offen (automatisch)
 *               ablegen  → der Spieler legt gleich viele Karten ab
 *               offen    → abgelegte Trümpfe werden gezeigt (automatisch)
 *               ansage   → bei Garde sans und Garde contre: Chelem ansagen oder losspielen
 *               play     → Stiche, end → Abrechnung
 *
 * Gezählt wird überall in halben Augen (König 9, Dame 7, Reiter 5, Bube 3, der Rest 1), zusammen 182.
 * Wer Partner ist, steht nicht im Zustand. Es folgt immer aus der gerufenen Karte.
 * order sind die Sitze, die mitspielen, ab dem ersten nach dem Geber, gegen den Uhrzeigersinn.
 */
export default (kit) => {
  const { show, sum, tarock, SUIT_NAMES, RANK_NAMES } = kit;
  const RANKS = 'A23456789TJNQK';                                    // das Ass ist die kleinste Karte
  const EXCUSE = 'T0.0'; const PETIT = 'T1.0'; const TOP = 'T21.0'; const BOUTS = [EXCUSE, PETIT, TOP];
  const isTrump = (c) => c[0] === 'T' && c !== EXCUSE;
  const height = (c) => (c[0] === 'T' ? tarock(c) : RANKS.indexOf(c[1]));
  /** Wert in halben Augen. */
  const worth = (c) => (c[0] === 'T' ? (BOUTS.includes(c) ? 9 : 1) : { K: 9, Q: 7, N: 5, J: 3 }[c[1]] || 1);
  const half = (n) => ({ de: String(n / 2).replace('.', ','), en: String(n / 2) });
  const low = (text) => text.toLowerCase();
  const cardText = (c) => (c === EXCUSE ? { de: 'Excuse', en: 'excuse' } : c[0] === 'T' ? { de: `Trumpf ${tarock(c)}`, en: `trump ${tarock(c)}` } : { de: `${SUIT_NAMES[c[0]].de}-${RANK_NAMES[c[1]].de}`, en: `${low(RANK_NAMES[c[1]].en)} of ${low(SUIT_NAMES[c[0]].en)}` });
  const listText = (cards) => { const l = cards.map(cardText); return { de: l.map((x) => x.de).join(', '), en: l.map((x) => x.en).join(', ') }; };
  const NUM = { de: ['null', 'ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf'], en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'] };

  /* ---------------------------------------------------------------- */
  /* Gebote und Zahlen                                                  */
  /* ---------------------------------------------------------------- */
  const LADDER = { alle: ['petite', 'garde', 'sans', 'contre'], ohne: ['garde', 'sans', 'contre'], pousse: ['petite', 'pousse', 'garde', 'sans', 'contre'] };
  const NAME = { petite: 'Petite', pousse: 'Pousse', garde: 'Garde', sans: 'Garde sans', contre: 'Garde contre' };
  const factor = (o, bid) => ({ petite: 1, pousse: 2, garde: o.gebote === 'pousse' ? 3 : 2, sans: 4, contre: 6 }[bid]);
  const SOCKEL = { petite: 25, pousse: 40, garde: 50, sans: 100, contre: 150 };
  const bidLabel = (o, b) => (o.wertung === 'sockel' ? `${NAME[b]} (${SOCKEL[b]})` : `${NAME[b]} (× ${factor(o, b)})`);
  const NEED = [56, 51, 41, 36];
  const picksUp = (bid) => bid !== 'sans' && bid !== 'contre';
  const sizes = (o, n) => (o.poignee === 'ohne' ? [] : o.poignee === 'gleich' ? [10, 13, 15] : { 3: [13, 15, 18], 4: [10, 13, 15], 5: [8, 10, 13] }[n]);
  const HANDFUL = [{ de: 'Poignée', en: 'Handful' }, { de: 'Doppelte Poignée', en: 'Double handful' }, { de: 'Dreifache Poignée', en: 'Triple handful' }];
  const handSize = (o, n) => (n === 5 ? (o.hund5 === 'acht' ? 14 : 15) : n === 4 ? 18 : 24);

  /* ---------------------------------------------------------------- */
  /* Stiche                                                             */
  /* ---------------------------------------------------------------- */
  /** Karten, die nie stechen und beim Besitzer bleiben: die Excuse, mit der Hausregel auch das blanke Petit. */
  const isPass = (state, c) => c === EXCUSE || (c === PETIT && state.schutz !== null);
  const leadOf = (state, trick) => trick.find((x) => !isPass(state, x.card)) || null;
  const topTrump = (state, trick) => trick.reduce((m, x) => (isTrump(x.card) && !isPass(state, x.card) ? Math.max(m, tarock(x.card)) : m), 0);
  /** Sitz, dem der Stich gehört, ohne den Sonderfall Chelem. */
  function holder(state, trick) {
    const lead = leadOf(state, trick); if (!lead) return trick[0].seat;
    const s = lead.card[0]; const m = topTrump(state, trick);
    return trick.filter((x) => !isPass(state, x.card) && (m ? tarock(x.card) === m : x.card[0] === s)).reduce((a, b) => (height(b.card) > height(a.card) ? b : a)).seat;
  }
  /** Im letzten Stich sticht die Excuse doch, wenn ihre Seite alle Stiche davor gemacht hat. */
  function trickWinner(state, trick) {
    if (state.winners.length === state.size - 1) {
      const x = trick.find((e) => e.card === EXCUSE); if (x && state.winners.every((w) => sideOf(state, w) === sideOf(state, x.seat))) return x.seat;
    }
    return holder(state, trick);
  }
  /** Erlaubte Karten. */
  function playable(state, seat) {
    const hand = state.hands[seat]; const { trick } = state; const lead = leadOf(state, trick);
    if (!trick.length) {
      if (state.called && state.opt.entame && !state.log.length) { const other = hand.filter((c) => c === state.called || c[0] !== state.called[0]); if (other.length) return other; }
      return hand;
    }
    if (!lead) return hand;
    const free = hand.filter((c) => isPass(state, c)); const s = isTrump(lead.card) ? 'T' : lead.card[0];
    if (s !== 'T') { const same = hand.filter((c) => c[0] === s); if (same.length) return same.concat(free); }
    const trumps = hand.filter((c) => isTrump(c) && !isPass(state, c)); if (!trumps.length) return hand;
    const m = topTrump(state, trick); const over = trumps.filter((c) => tarock(c) > m);
    return (over.length ? over : trumps).concat(free);
  }

  /* ---------------------------------------------------------------- */
  /* Parteien                                                           */
  /* ---------------------------------------------------------------- */
  /** Sitz mit der gerufenen Karte, null ohne Partner: zu dritt, zu viert, oder wenn der Spieler sie selbst hat oder sie im Hund liegt. */
  function partnerOf(state) {
    if (!state.called) return null; const x = state.log.find((e) => e.card === state.called);
    const s = x ? x.seat : state.order.find((i) => state.hands[i].includes(state.called)); return s === undefined || s === state.game.seat ? null : s;
  }
  /** Weiß der ganze Tisch, wer zusammengehört? */
  const settled = (state) => !state.called || state.phase === 'end' || state.taken.includes(state.called) || state.log.some((x) => x.card === state.called);
  /** Gehört der Sitz zur Spielerseite? Die Wahrheit, nur für Abrechnung und eigenes Wissen. */
  const sideOf = (state, seat) => seat === state.game.seat || seat === partnerOf(state);
  /** Was der Sitz (oder mit -1 der Tisch) über die Seiten weiß: true Spielerseite, false Verteidiger, null offen. */
  function sidesFor(state, me) {
    if (!state.game) return state.hands.map(() => null); const all = settled(state);
    return state.hands.map((_, s) => {
      if (!state.order.includes(s)) return null; if (s === state.game.seat) return true; if (all) return sideOf(state, s);
      if (me < 0) return null; const p = partnerOf(state); if (s === me) return s === p;
      if (me === p || (me === state.game.seat && state.hands[me].includes(state.called))) return false; return null;
    });
  }

  /* ---------------------------------------------------------------- */
  /* Zählen und Abrechnen                                               */
  /* ---------------------------------------------------------------- */
  /** Zählt die Stiche der Spielerseite in halben Augen. aside: das Abgelegte (oder der Hund) zählt mit. */
  function tally(state, aside = true) {
    const { n } = state; const mine = state.order.reduce((o, s) => ({ ...o, [s]: sideOf(state, s) }), {}); const full = state.winners.length; const out = { pts: 0, bouts: 0, tricks: 0, petit: 0 };
    out.tricks = state.winners.filter((w) => mine[w]).length; const own = aside && state.game.bid !== 'contre'; const done = full === state.size;
    const add = (c, k = worth(c)) => { out.pts += k; if (BOUTS.includes(c)) out.bouts += 1; };
    if (aside) for (const c of state.aside) if (own) add(c);
    for (let k = 0; k < full; k++) {
      const won = mine[state.winners[k]]; const last = done && k === full - 1;
      for (const { seat, card } of state.log.slice(k * n, (k + 1) * n)) {
        const his = mine[seat]; const has = his ? out.tricks > 0 || own : full - out.tricks > 0 || (aside && !own);
        const keep = isPass(state, card) && (!done || has) && (!last || card !== EXCUSE || state.opt.excuse === 'behalten' || state.winners[k] === seat);
        if (!keep) { if (won) add(card); } else if (his) add(card, won ? worth(card) : worth(card) - 1); else if (won) out.pts += 1;   // Ausgleichskarte: eine halbe
      }
    }
    if (done && state.opt.petitbout !== 'ohne') {
      // Petit im letzten Stich. Beim Chelem mit der Excuse zum Schluss zählt der vorletzte.
      const tail = state.log.slice(-n); const slam = tail.some((x) => x.card === EXCUSE && x.seat === state.winners[full - 1]); const at = slam ? full - 2 : full - 1;
      const cards = state.log.slice(at * n, (at + 1) * n); if (at >= 0 && cards.some((x) => x.card === PETIT) && !isPass(state, PETIT)) out.petit = mine[state.winners[at]] ? 1 : -1;
    }
    return out;
  }
  const plus = (n) => (n < 0 ? `−${-n}` : `+${n}`);
  /**
   * Abrechnung aus Zahlen. r: { bid, pts (halbe Augen), bouts, petit (1, 0, -1), poignees (Stufen 0 bis 2), slam: '' | 'ja' | 'gegen', angesagt }
   * Ergebnis: won, value (Punkte je Verteidiger, aus Sicht der Spielerseite), lines
   */
  function settle(o, r) {
    const need = NEED[r.bouts] * 2; const won = r.pts >= need; const s = won ? 1 : -1; const f = o.wertung === 'sockel' ? 1 : factor(o, r.bid); const base = o.wertung === 'sockel' ? SOCKEL[r.bid] : 25; const lines = [];
    let diff = Math.ceil(Math.abs(r.pts - need) / 2); const exact = diff; if (o.rundung) diff = Math.round(diff / o.rundung) * o.rundung;
    const bouts = r.bouts === 1 ? { de: 'einem Bout', en: 'one bout' } : r.bouts ? { de: `${NUM.de[r.bouts]} Bouts`, en: `${NUM.en[r.bouts]} bouts` } : null;
    lines.push({ label: { de: 'Augen der Spielerseite', en: 'Declaring side’s points' }, value: half(r.pts) });
    lines.push({ label: bouts ? { de: `Nötig mit ${bouts.de}`, en: `Needed with ${bouts.en}` } : { de: 'Nötig ohne Bout', en: 'Needed without a bout' }, value: String(NEED[r.bouts]) });
    lines.push({ label: diff === exact ? { de: 'Sockel und Abstand', en: 'Base and difference' } : { de: `Sockel und Abstand (${exact}, gerundet)`, en: `Base and difference (${exact}, rounded)` }, value: `${base} + ${diff}` });
    let value = (base + diff) * f * s; if (f > 1) lines.push({ label: NAME[r.bid], value: `× ${f}` });
    const extra = (k, label) => { if (!lines.some((l) => l.sum)) lines.push({ sum: true, label: won ? { de: 'Gewonnen', en: 'Won' } : { de: 'Verloren', en: 'Lost' }, value: plus(value) }); value += k; lines.push({ label, value: plus(k) }); };
    if (r.petit) extra(r.petit * 10 * (o.petitbout === 'fest' ? 1 : f), r.petit > 0 ? { de: 'Petit au bout', en: 'Petit au bout' } : { de: 'Petit au bout der Gegner', en: 'Petit au bout for the defenders' });
    for (const k of r.poignees || []) extra(s * (20 + 10 * k) * (o.poigneemal ? f : 1), HANDFUL[k]);
    if (o.chelem !== 'ohne') {
      if (r.slam === 'ja' && r.angesagt) extra(400, { de: 'Chelem, angesagt', en: 'Slam, announced' }); else if (r.angesagt) extra(-200, { de: 'Angesagter Chelem verfehlt', en: 'Announced slam missed' });
      else if (r.slam === 'ja' && o.chelem !== 'angesagt') extra(200, { de: 'Chelem: alle Stiche', en: 'Slam: every trick' }); if (r.slam === 'gegen' && o.chelem === 'alle') extra(-200, { de: 'Chelem der Verteidiger', en: 'Slam by the defenders' });
    }
    return { won, value, need, lines: lines.map(({ label, value: v }) => ({ label, value: v })) };
  }

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                             */
  /* ---------------------------------------------------------------- */
  const trumpsIn = (hand) => hand.filter(isTrump);
  const isSec = (hand) => hand.includes(PETIT) && !hand.includes(EXCUSE) && trumpsIn(hand).length === 1;
  const next = (state, seat) => state.order[(state.order.indexOf(seat) + 1) % state.n];

  /** Gespielt und gegeben wird gegen den Uhrzeigersinn, wie in Frankreich: Der Nächste hat die kleinere Nummer. */
  const before = (state) => (state.dealer + state.hands.length - 1) % state.hands.length;

  function deal(state, ctx) {
    const m = state.hands.length; const sit = state.opt.fuenf === 'aussetzen' && m === 5; state.order = Array.from({ length: m }, (_, i) => (state.dealer + (m - 1) * (i + 1)) % m).filter((s) => !(sit && s === state.dealer)); state.n = state.order.length;
    const { n } = state; state.size = handSize(state.opt, n); state.first = state.order[0]; const cards = kit.shuffle(kit.buildDeck({ ranks: RANKS.split(''), tarock: true }), ctx.rng);
    state.hands = state.hands.map((_, s) => { const i = state.order.indexOf(s); return i < 0 ? [] : cards.slice(i * state.size, (i + 1) * state.size); });
    state.dog = cards.slice(n * state.size); state.bids = state.hands.map(() => null); state.turn = state.first; state.phase = 'bieten'; state.sec = null;
    ctx.emit({ type: 'deal' });
    const sec = state.order.find((s) => isSec(state.hands[s])); if (sec === undefined) return;
    if (state.opt.petitsec === 'neu') { state.phase = 'neu'; state.sec = sec; ctx.emit({ type: 'say', sound: 'announce', seat: sec, text: { de: 'Petit sec!', en: 'Petit sec!' } }); }
    if (state.opt.petitsec === 'darf') { state.phase = 'sec'; state.sec = sec; }
  }
  /** Karten, die der Spieler ablegen darf. Trümpfe erst, wenn es ohne sie nicht reicht. */
  function discards(state) {
    const hand = state.hands[state.game.seat]; const plain = hand.filter((c) => c[0] !== 'T' && c[1] !== 'K' && c !== state.called); const trumps = trumpsIn(hand).filter((c) => !BOUTS.includes(c));
    const short = Math.max(0, state.dog.length - plain.length); const used = state.chosen.filter(isTrump).length;
    return { plain, trumps: state.opt.ablegen === 'frei' ? trumps : short > used ? trumps : trumps.filter((c) => state.chosen.includes(c)), short };
  }
  function takeOn(state, ctx) {
    const { game } = state;
    if (picksUp(game.bid) && !(state.opt.rufzeit !== 'nach' && calls(state) && !state.called)) { state.phase = 'hund'; ctx.emit({ type: 'flip' }); } else if (calls(state) && !state.called) state.phase = 'ruf'; else { state.aside = state.dog.slice(); if (state.opt.chelem === 'ohne') begin(state, ctx); else state.phase = 'ansage'; }
  }
  const calls = (state) => state.n === 5;
  function begin(state, ctx) {
    state.phase = 'play'; state.chosen = []; state.turn = state.slam && state.opt.chelemvor ? state.game.seat : state.first; const s = state.order.find((x) => isSec(state.hands[x])); state.schutz = state.opt.petitsec === 'schutz' && s !== undefined ? s : null;
    if (state.slam) ctx.emit({ type: 'say', sound: 'fire', seat: state.game.seat, text: { de: 'Chelem!', en: 'Slam!' } });
  }
  function bidsOver(state, ctx) {
    const best = state.order.filter((s) => state.bids[s] !== 'pass').at(-1);
    if (best === undefined) { state.phase = 'neu'; return; }
    state.game = { seat: best, bid: state.bids[best] }; takeOn(state, ctx);
  }
  /** Gebote, die jetzt hoch genug sind. */
  function openBids(state) { const l = LADDER[state.opt.gebote]; const high = Math.max(-1, ...state.bids.filter((b) => b && b !== 'pass').map((b) => l.indexOf(b))); return l.slice(high + 1); }
  const mustBid = (state) => state.opt.passen === 'muss' && state.turn === state.order.at(-1) && state.bids.every((b) => !b || b === 'pass');

  /** Was ein Sitz vor seiner ersten Karte ansagen darf. */
  function claims(state, seat) {
    if (state.phase !== 'play' || state.log.some((x) => x.seat === seat)) return []; const hand = state.hands[seat]; const k = trumpsIn(hand).length; const all = k + (hand.includes(EXCUSE) ? 1 : 0); const { misere } = state.opt;
    const out = (state.poignees.some((x) => x.seat === seat) ? [] : sizes(state.opt, state.n)).map((size, i) => ({ id: `poignee:${i}`, size, i })).filter((x) => x.size <= all).map((x) => ({ id: x.id, label: { de: `${HANDFUL[x.i].de} zeigen (${x.size} Trümpfe)`, en: `Show ${low(HANDFUL[x.i].en)} (${x.size} trumps)` }, tone: 'gold', quiet: true }));
    if (state.misere.some((x) => x.seat === seat)) return out;
    if ((misere === 'trumpf' || misere === 'beide') && !all) out.push({ id: 'misere:trumpf', label: { de: 'Misère: kein Trumpf (+10)', en: 'Misère: no trumps (+10)' }, tone: 'green', quiet: true });
    if ((misere === 'bild' || misere === 'beide') && !hand.some((c) => c[0] !== 'T' && 'KQNJ'.includes(c[1]))) out.push({ id: 'misere:bild', label: { de: 'Misère: kein Bild (+10)', en: 'Misère: no court card (+10)' }, tone: 'green', quiet: true });
    return out;
  }
  /** Welche Trümpfe eine Poignée zeigt: die Excuse nur, wenn sie gebraucht wird. Verdeckt bleiben zuerst das Petit, dann die höchsten. */
  function handful(hand, size) {
    const t = trumpsIn(hand).sort((a, b) => tarock(a) - tarock(b)); if (t.length < size) return [EXCUSE, ...t];
    const out = t.slice(); if (out.length > size && out[0] === PETIT) out.shift(); return out.slice(0, size);
  }

  /** Farben abwechselnd schwarz und rot, dann die Trümpfe. Je Gruppe aufsteigend, die Excuse ganz rechts. */
  function sortHand(hand) {
    const by = (s) => hand.filter((c) => c[0] === s).sort((a, b) => height(a) - height(b)); const black = ['S', 'C'].map(by).filter((l) => l.length); const red = ['H', 'D'].map(by).filter((l) => l.length);
    const [a, b] = red.length > black.length ? [red, black] : [black, red]; const out = []; for (let i = 0; i < 2; i++) { if (a[i]) out.push(...a[i]); if (b[i]) out.push(...b[i]); }
    return out.concat(trumpsIn(hand).sort((x, y) => tarock(x) - tarock(y)), hand.includes(EXCUSE) ? [EXCUSE] : []);
  }

  /* ---------------------------------------------------------------- */
  /* Was der Tisch über die Blätter weiß                                 */
  /* ---------------------------------------------------------------- */
  /** Je Sitz: Farben, die er nicht mehr hat, und der höchste Trumpf, den er noch haben kann. */
  function knowledge(state) {
    const out = state.hands.map(() => ({ gone: {}, cap: 21 })); const { n, log } = state;
    for (let k = 0; k < log.length; k += n) {
      const trick = log.slice(k, k + n);
      trick.forEach((x, i) => {
        const before = trick.slice(0, i); const lead = leadOf(state, before); if (!lead || isPass(state, x.card)) return; const s = isTrump(lead.card) ? 'T' : lead.card[0]; const mine = isTrump(x.card) ? 'T' : x.card[0]; const it = out[x.seat];
        if (mine !== s) { if (s !== 'T') it.gone[s] = true; if (mine !== 'T') { it.cap = 0; return; } }
        if (mine === 'T') { const m = topTrump(state, before); if (tarock(x.card) < m) it.cap = Math.min(it.cap, m); }
      });
    }
    return out;
  }
  /** Unabhängige Kopie. */
  const copy = (state) => ({
    ...state, opt: { ...state.opt }, hands: state.hands.map((h) => h.slice()), order: state.order.slice(), dog: state.dog.slice(), aside: state.aside.slice(), taken: state.taken.slice(), open: state.open.slice(), chosen: state.chosen.slice(), bids: state.bids.slice(),
    game: state.game && { ...state.game }, trick: state.trick.slice(), log: state.log.slice(), winners: state.winners.slice(), shown: state.shown.map((l) => l.slice()), poignees: state.poignees.slice(), misere: state.misere.slice(),
  });
  /**
   * Verteilt Karten zufällig auf Plätze: room[i] Karten für Platz i, may(i, karte) sagt, ob er sie haben kann.
   * Ist alles voll, wird entlang einer Tauschkette Platz geschaffen. null, wenn es nicht aufgeht.
   */
  function spread(cards, room, may, rng) {
    const m = room.length; const out = room.map(() => []); const ways = new Map(cards.map((c) => [c, room.map((_, i) => i).filter((i) => room[i] && may(i, c))]));
    const place = (card, seen) => {
      const who = ways.get(card); let free = 0; for (const i of who) free += room[i] - out[i].length;
      if (free > 0) { let x = rng() * free; for (const i of who) { x -= room[i] - out[i].length; if (x < 0) { out[i].push(card); return true; } } }
      for (const i of who) {
        if (seen[i]) continue; seen[i] = true;
        for (let k = 0; k < out[i].length; k++) { const c = out[i][k]; out[i][k] = card; if (place(c, seen)) return true; out[i][k] = c; }
      }
      return false;
    };
    for (const c of kit.shuffle(cards, rng).sort((a, b) => ways.get(a).length - ways.get(b).length)) if (!place(c, new Array(m).fill(false))) return null;
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                              */
  /* ---------------------------------------------------------------- */
  const suitText = (s) => (s === 'T' ? { de: 'Trumpf', en: 'trumps' } : { de: SUIT_NAMES[s].de, en: low(SUIT_NAMES[s].en) });
  const s = (i) => `{s${i}}`;
  const nCards = (k) => ({ de: k === 1 ? 'eine Karte' : `${NUM.de[k] || k} Karten`, en: k === 1 ? 'one card' : `${NUM.en[k] || k} cards` });

  function makePrompt(state, seat) {
    const { phase, game, trick } = state; const me = seat === state.turn; const t = state.turn;
    if (phase === 'end') return { de: 'Runde beendet', en: 'Deal over' };
    if (phase === 'neu') return state.sec !== null ? (state.sec === seat ? { de: 'Du hast als einzigen Trumpf die 1. Es wird neu gegeben', en: 'The 1 is your only trump. The cards are dealt again' } : { de: `${s(state.sec)} hat als einzigen Trumpf die 1. Es wird neu gegeben`, en: `The 1 is the only trump of ${s(state.sec)}. The cards are dealt again` }) : { de: 'Alle haben gepasst. Der Nächste gibt neu', en: 'Everyone passed. The next dealer deals again' };
    if (phase === 'sec') return state.sec === seat ? { de: 'Die 1 ist dein einziger Trumpf. Neu geben?', en: 'The 1 is your only trump. Deal again?' } : { de: `${s(state.sec)} hat das Petit blank und entscheidet, ob neu gegeben wird`, en: `${s(state.sec)} has the petit as the only trump and decides whether to deal again` };
    if (phase === 'bieten') {
      if (!me) return { de: `${s(t)} überlegt, was geboten wird`, en: `${s(t)} is thinking about a bid` };
      const best = state.order.filter((x) => state.bids[x] && state.bids[x] !== 'pass').at(-1);
      return best === undefined ? (mustBid(state) ? { de: 'Alle haben gepasst: Als Geber musst du spielen', en: 'Everyone passed: as the dealer you must play' } : { de: 'Dein Gebot: Willst du gegen alle spielen?', en: 'Your bid: will you take on the others?' }) : { de: `${s(best)} bietet ${NAME[state.bids[best]]}. Bietest du mehr?`, en: `${s(best)} bids ${NAME[state.bids[best]]}. Will you go higher?` };
    }
    const mine = game.seat === seat;
    if (phase === 'ruf') return mine ? { de: `Ruf ${callRank(state) === 'K' ? 'einen König' : callRank(state) === 'Q' ? 'eine Dame' : 'einen Reiter'}: Wer die Karte hat, ist dein Partner`, en: `Call a ${callRank(state) === 'K' ? 'king' : callRank(state) === 'Q' ? 'queen' : 'knight'}: whoever holds it is your partner` } : { de: `${s(game.seat)} ruft eine Karte`, en: `${s(game.seat)} is calling a card` };
    if (phase === 'hund') return mine ? { de: 'Der Hund wird aufgedeckt. Gleich nimmst du ihn auf', en: 'The dog is turned up. You take it in a moment' } : { de: `Der Hund geht an ${s(game.seat)}`, en: `The dog goes to ${s(game.seat)}` };
    if (phase === 'ablegen') {
      if (!mine) return { de: `${s(game.seat)} legt ${nCards(state.dog.length).de} ab`, en: `${s(game.seat)} is putting ${nCards(state.dog.length).en} aside` };
      const k = state.dog.length - state.chosen.length; return k ? { de: `Leg ${state.chosen.length ? `noch ${nCards(k).de}` : nCards(k).de} ab`, en: `Put ${state.chosen.length ? `${nCards(k).en} more` : nCards(k).en} aside`.replace(/ (cards?) more aside/, ' more $1 aside') } : { de: 'Diese Karten legst du ab. Sie zählen am Ende für dich', en: 'These cards go aside. They count for you at the end' };
    }
    if (phase === 'offen') return { de: `${mine ? 'Du zeigst' : `${s(game.seat)} zeigt`} abgelegte Trümpfe: ${state.open.map(tarock).join(', ')}`, en: `${mine ? 'You show' : `${s(game.seat)} shows`} trumps put aside: ${state.open.map(tarock).join(', ')}` };
    if (phase === 'ansage') return mine ? { de: `${NAME[game.bid]}: Der Hund bleibt zu. Willst du alle Stiche ansagen?`, en: `${NAME[game.bid]}: the dog stays closed. Will you announce every trick?` } : { de: `${s(game.seat)} spielt ${NAME[game.bid]}`, en: `${s(game.seat)} plays ${NAME[game.bid]}` };
    if (state.zeigt !== null) {
      const x = state.poignees.at(-1); const full = x.cards.includes(EXCUSE); const l = trumpsIn(x.cards).map(tarock).sort((a, b) => a - b).join(', ');
      return x.seat === seat ? { de: `Du zeigst ${x.cards.length} Trümpfe`, en: `You show ${x.cards.length} trumps` } : { de: `${s(x.seat)} zeigt ${l}${full ? ' und die Excuse, mehr Trümpfe sind es nicht' : ''}`, en: `${s(x.seat)} shows ${l}${full ? ' and the excuse, there are no more trumps' : ''}` };
    }
    if (trick.length === state.n) { const w = trickWinner(state, trick); const k = half(sum(trick, (x) => worth(x.card))); return w === seat ? { de: `Dein Stich mit ${k.de} Augen`, en: `Your trick, ${k.en} points` } : { de: `Stich für ${s(w)}: ${k.de} Augen`, en: `${s(w)} takes the trick, ${k.en} points` }; }
    if (!me) return { de: `${s(t)} ist dran`, en: `${s(t)} to play` };
    const lead = leadOf(state, trick); const hand = state.hands[seat];
    if (!trick.length) return state.called && state.opt.entame && !state.log.length ? { de: `Du spielst aus. ${suitText(state.called[0]).de} ist im ersten Stich tabu`, en: `You lead. ${SUIT_NAMES[state.called[0]].en} are off limits in the first trick` } : { de: 'Du spielst aus', en: 'You lead' };
    if (!lead) return { de: 'Die Excuse liegt vorn: Deine Karte bestimmt die Farbe', en: 'The excuse was led: your card sets the suit' };
    const suit = isTrump(lead.card) ? 'T' : lead.card[0]; const m = topTrump(state, trick); const own = trumpsIn(hand).filter((c) => !isPass(state, c));
    if (suit !== 'T' && hand.some((c) => c[0] === suit)) return { de: `Du bist dran: ${suitText(suit).de} bedienen`, en: `Your turn: follow ${suitText(suit).en}` };
    if (!own.length) return suit === 'T' ? { de: 'Kein Trumpf: Wirf irgendetwas ab', en: 'No trumps: throw off anything' } : { de: `Weder ${suitText(suit).de} noch Trumpf: Wirf irgendetwas ab`, en: `Neither ${suitText(suit).en} nor trumps: throw off anything` };
    const over = own.some((c) => tarock(c) > m); const start = suit === 'T' ? { de: 'Trumpf bedienen', en: 'Follow with a trump' } : { de: `Kein ${suitText(suit).de}: Du musst trumpfen`, en: `No ${suitText(suit).en}: you must trump` };
    return !m ? start : over ? { de: `${start.de}, höher als die ${m}`, en: `${start.en}, higher than the ${m}` } : { de: `${start.de}, aber höher als die ${m} geht nicht`, en: `${start.en}, though you cannot beat the ${m}` };
  }

  const callRank = (state) => { const hand = state.hands[state.game.seat]; const all = (r) => 'CSHD'.split('').every((x) => hand.includes(`${x}${r}.0`)); return state.opt.ruf !== 'dame' || !all('K') ? 'K' : !all('Q') ? 'Q' : 'N'; };

  /** Warum geht diese Karte gerade nicht? */
  function whyNot(state, seat, ok) {
    const out = {}; const put = (c, de, en) => { out[c] = { de, en }; };
    if (state.phase === 'ablegen') {
      const { short } = discards(state);
      for (const c of state.hands[seat]) if (!ok.includes(c)) { if (BOUTS.includes(c)) put(c, 'Einen Bout darf man nicht ablegen', 'You may not put a bout aside'); else if (c === state.called) put(c, 'Die gerufene Karte bleibt auf der Hand', 'The called card stays in your hand'); else if (c[1] === 'K' && c[0] !== 'T') put(c, 'Könige darf man nicht ablegen', 'You may not put kings aside'); else if (isTrump(c) && !short && state.opt.ablegen !== 'frei') put(c, 'Trümpfe nur, wenn es ohne sie nicht reicht', 'Trumps only if you have nothing else to put aside'); else put(c, 'Es sind genug. Nimm zum Tauschen erst eine zurück', 'That is enough. Take one back first to swap'); }
      return out;
    }
    const lead = leadOf(state, state.trick);
    for (const c of state.hands[seat]) {
      if (ok.includes(c)) continue;
      if (!lead) { put(c, `${suitText(c[0]).de} ist im ersten Stich tabu, außer mit der gerufenen Karte selbst`, `${SUIT_NAMES[c[0]].en} may not be led to the first trick, except with the called card itself`); continue; }
      const suit = isTrump(lead.card) ? 'T' : lead.card[0]; const m = topTrump(state, state.trick);
      if (suit !== 'T' && state.hands[seat].some((x) => x[0] === suit)) put(c, `Du musst ${suitText(suit).de} bedienen`, `You must follow ${suitText(suit).en}`);
      else if (isTrump(c)) put(c, `Du musst höher trumpfen als die ${m}, denn du kannst es`, `You must beat the ${m}, because you can`);
      else if (suit === 'T') put(c, 'Trumpf ist ausgespielt: Du musst Trumpf legen', 'Trumps were led: you must play a trump'); else put(c, `Kein ${suitText(suit).de}: Du musst trumpfen`, `No ${suitText(suit).en}: you must play a trump`);
    }
    return out;
  }

  /** Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt. */
  function tip(state, seat) {
    const { phase, trick, game } = state; const hand = state.hands[seat]; const known = sidesFor(state, seat);
    if (phase === 'sec') return { de: 'Allein kannst du die 1 kaum retten. Meist ist neu geben besser.', en: 'On its own the 1 is hard to save. Dealing again is usually better.' };
    if (phase === 'bieten') {
      const t = trumpsIn(hand).length; const b = BOUTS.filter((c) => hand.includes(c)).length; const k = hand.filter((c) => c[1] === 'K' && c[0] !== 'T').length;
      const some = (x, one, many) => (x > 1 ? `${NUM.de[x] || x} ${many}` : x ? one : `k${one}`); const few = (x, one) => (x > 1 ? `${NUM.en[x] || x} ${one}s` : x ? `one ${one}` : `no ${one}s`);
      const have = { de: `Du hast ${some(t, 'einen Trumpf', 'Trümpfe')}, ${some(b, 'einen Bout', 'Bouts')} und ${some(k, 'einen König', 'Könige')}.`, en: `You hold ${few(t, 'trump')}, ${few(b, 'bout')} and ${few(k, 'king')}.` }; const want = { 3: 9, 4: 7, 5: 6 }[state.n];
      return { de: `${have.de} Gut sind etwa ${NUM.de[want] || want} Trümpfe mit zwei Bouts. Bouts sind Excuse, 1 und 21.`, en: `${have.en} About ${NUM.en[want] || want} trumps with two bouts are good. Bouts are the excuse, the 1 and the 21.` };
    }
    if (phase === 'ruf') return callRank(state) !== 'K' ? { de: 'Du hast alle Könige. Deshalb darfst du die nächsthöhere Karte rufen.', en: 'You hold every king, so you may call the next card down.' } : { de: 'Ruf den König einer Farbe, in der du selbst ein paar Karten hast. Dein Partner bleibt geheim, bis die Karte fällt.', en: 'Call the king of a suit in which you hold a few cards. Your partner stays secret until the card is played.' };
    if (phase === 'ablegen') return { de: 'Werde kurze Farben ganz los, dann kannst du sie später stechen. Damen ohne König sind hier sicher.', en: 'Get rid of short suits completely so that you can trump them later. Queens without a king are safe here.' };
    if (phase === 'ansage') return { de: 'Chelem heißt: jeden Stich gewinnen. Angesagt bringt er 400, geht er schief, kostet er 200.', en: 'A slam means winning every trick. Announced it brings 400, but costs 200 if it fails.' };
    if (phase !== 'play') return null;
    const c = claims(state, seat); if (c.some((a) => a.id.startsWith('poignee'))) return { de: 'Eine Poignée bringt der Seite Punkte, die gewinnt. Du verrätst dafür deine Trümpfe.', en: 'A handful gives points to whichever side wins. In return you reveal your trumps.' };
    if (c.length) return { de: 'Die Misère bringt dir 10 Punkte von jedem, egal wie das Spiel ausgeht.', en: 'The misère brings you 10 points from everyone, whatever the result.' };
    const mine = known[seat]; const lead = leadOf(state, trick); const secret = known.some((x, i) => x === null && state.order.includes(i));
    if (hand.includes(PETIT) && hand.length > 1 && lead && (lead.card[0] !== 'T') && !hand.some((x) => x[0] === lead.card[0]) && !topTrump(state, trick) && trick.length === state.n - 1) return { de: 'Niemand kann mehr übertrumpfen: Jetzt bringst du die 1 sicher nach Hause.', en: 'Nobody can overtrump any more: now you bring the 1 home safely.' };
    if (!trick.length) {
      if (seat === game.seat) return trumpsIn(hand).length >= Math.ceil(hand.length / 2.6) ? { de: 'Mit vielen Trümpfen ziehst du den anderen ihre heraus. Oder spiel deine längste Farbe, bis sie stechen müssen.', en: 'With many trumps you can draw theirs. Or lead your longest suit until they have to trump.' } : { de: 'Spiel deine längste Farbe. Die anderen müssen dann stechen und verlieren Trümpfe.', en: 'Lead your longest suit. The others then have to trump and lose their trumps.' };
      if (mine) return { de: 'Du bist heimlich Partner. Spiel, was dem Spieler hilft, aber verrate dich nicht zu früh.', en: 'You are the secret partner. Help the declarer, but do not give yourself away too early.' };
      if (secret) return { de: 'Noch weiß niemand, wer der Partner ist. Achte darauf, wer dem Spieler Augen gibt.', en: 'Nobody knows the partner yet. Watch who gives points to the declarer.' };
      return { de: `Als Verteidiger spielst du Farben an, die ${s(game.seat)} stechen muss. Trümpfe spart ihr euch auf.`, en: `As a defender lead suits that ${s(game.seat)} has to trump. Save your own trumps.` };
    }
    if (hand.includes(EXCUSE) && state.size - state.winners.length === 2) return { de: 'Spiel die Excuse jetzt. Im letzten Stich geht sie verloren.', en: 'Play the excuse now. In the last trick it would be lost.' };
    if (!lead) return { de: 'Die Excuse zählt nicht als Farbe. Du legst, was du willst.', en: 'The excuse has no suit. Play whatever you like.' };
    const suit = isTrump(lead.card) ? 'T' : lead.card[0]; const w = holder(state, trick); const friend = known[w] !== null && known[w] === mine;
    if (suit !== 'T' && hand.some((x) => x[0] === suit)) return friend ? { de: 'Der Stich gehört gerade deiner Seite. Hält er, sind hier Augen gut aufgehoben.', en: 'Your side is winning this trick. If it holds, this is a good place for points.' } : { de: 'Die höchste Karte ist der König, die kleinste das Ass. Dame, Reiter und Bube zählen auch.', en: 'The king is highest, the ace lowest. Queen, knight and jack count points too.' };
    if (!trumpsIn(hand).length) return friend ? { de: 'Du bist frei. Der Stich gehört deiner Seite: Gib Augen hinein.', en: 'You are free to choose. Your side owns the trick: throw in points.' } : { de: 'Diesen Stich kannst du nicht gewinnen. Gib etwas ohne Wert.', en: 'You cannot win this trick. Give something worthless.' };
    return hand.includes(EXCUSE) ? { de: 'Übertrumpfen ist Pflicht. Mit der Excuse kannst du dich einmal drücken.', en: 'Overtrumping is a duty. The excuse lets you off once.' } : { de: 'Übertrumpfen ist Pflicht, auch über deine eigene Seite hinweg.', en: 'Overtrumping is a duty, even over your own side.' };
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, id) {
    const [verb, arg] = id.split(/:(.*)/); const { game, trick } = state;
    if (verb === 'pass') return { de: 'dafür reicht dein Blatt nicht', en: 'your hand is not good enough for that' };
    if (verb === 'biete') return arg === 'petite' ? { de: 'dein Blatt ist gut genug für das kleinste Gebot', en: 'your hand is good enough for the lowest bid' } : picksUp(arg) ? { de: 'dein Blatt ist stark, das zahlt sich mehrfach aus', en: 'your hand is strong, and that pays several times over' } : { de: 'dein Blatt gewinnt auch ohne den Hund', en: 'your hand wins even without the dog' };
    if (verb === 'ruf') return state.hands[seat].includes(`${arg}.0`) ? { de: 'du bist stark genug, um allein zu spielen', en: 'you are strong enough to play alone' } : { de: 'dieser König hilft deinen eigenen Karten am meisten', en: 'this king helps your own cards most' };
    if (verb === 'weg') return state.chosen.includes(arg) ? { de: 'eine andere Karte ist hier besser', en: 'another card is better here' } : worth(arg) > 3 ? { de: 'so sind die Augen in Sicherheit', en: 'this keeps the points safe' } : { de: 'so wird eine Farbe kürzer', en: 'this shortens a suit' };
    if (verb === 'ablegen' || verb === 'los') return { de: 'so hast du die beste Aussicht', en: 'this gives you the best chance' };
    if (verb === 'chelem') return { de: 'du kannst jeden Stich gewinnen', en: 'you can win every trick' };
    if (verb === 'poignee') return { de: 'du gewinnst das Spiel wahrscheinlich, dann bringt sie Punkte', en: 'you will probably win, and then it brings points' };
    if (verb === 'misere') return { de: 'die 10 Punkte bekommst du auf jeden Fall', en: 'you get the 10 points in any case' };
    if (verb === 'neugeben') return { de: 'allein ist die 1 kaum zu retten', en: 'on its own the 1 can hardly be saved' };
    if (verb !== 'karte') return null;
    const legal = playable(state, seat); if (legal.length === 1) return { de: 'etwas anderes darfst du nicht spielen', en: 'it is the only card you may play' };
    const known = sidesFor(state, seat); const mine = known[seat]; const lead = leadOf(state, trick);
    if (arg === EXCUSE) return { de: 'so sparst du dir eine bessere Karte, und die Excuse bleibt eurer Seite', en: 'this saves a better card, and the excuse stays with your side' };
    if (arg === state.called) return { de: 'so zeigst du dich und holst die Augen', en: 'this shows who you are and brings in the points' };
    if (!lead) {
      if (isTrump(arg)) return mine ? { de: 'so ziehst du den anderen Trumpf', en: 'this draws the others’ trumps' } : { de: 'so kommt das Petit des Spielers in Gefahr', en: 'this puts the declarer’s petit in danger' };
      if (arg[1] === 'K') return { de: 'der König gewinnt, solange niemand sticht', en: 'the king wins as long as nobody trumps' };
      return mine ? { de: 'in dieser Farbe müssen die anderen bald stechen', en: 'the others will soon have to trump this suit' } : { de: 'diese Farbe tut dem Spieler am meisten weh', en: 'this suit hurts the declarer most' };
    }
    const now = trick.concat({ seat, card: arg }); const w = holder(state, now); const last = now.length === state.n;
    if (w === seat) return last ? { de: 'damit gehört dir der Stich', en: 'this wins you the trick' } : { de: 'damit liegst du vorn', en: 'this puts you in front' };
    if (known[w] !== null && known[w] === mine) return worth(arg) > 1 ? { de: 'der Stich gehört eurer Seite, da passen Augen hinein', en: 'your side owns the trick, so points belong there' } : { de: 'der Stich gehört ohnehin eurer Seite', en: 'your side owns the trick anyway' };
    return worth(arg) > 1 ? { de: 'die anderen Karten brauchst du noch', en: 'you still need your other cards' } : { de: 'so verschenkst du am wenigsten', en: 'this gives away the least' };
  }

  /* ---------------------------------------------------------------- */
  return {
    explain,
    /* Für ai.js und die Tests */
    settle, tally, playable, sideOf, partnerOf, knowledge, sizes, worth, discards, handful, factor, isSec, LADDER, picksUp,

    setup(ctx) {
      const o = ctx.options; const m = ctx.players;
      const state = {
        phase: 'bieten', dealer: ctx.dealer, n: m, size: 0, order: [], first: 0, turn: 0,
        opt: { ...o, rundung: Number(o.rundung) || 0 },
        hands: Array.from({ length: m }, () => []), dog: [], taken: [], aside: [], open: [], chosen: [], slam: false, bids: [], sec: null, schutz: null, game: null, called: null,
        trick: [], log: [], winners: [], shown: Array.from({ length: m }, () => []), poignees: [], misere: [], zeigt: null, foul: null,
      };
      deal(state, ctx); return state;
    },

    turn(state) {
      const { phase } = state; if (phase === 'sec') return state.sec; if (phase === 'bieten') return state.turn; if (phase === 'ruf' || phase === 'ablegen' || phase === 'ansage') return state.game.seat;
      return phase === 'play' && state.trick.length < state.n && state.zeigt === null ? state.turn : null;
    },

    auto(state) {
      const { phase } = state; if (phase === 'neu') return { id: 'neu', delay: state.sec === null ? 1900 : 3200 }; if (phase === 'hund') return { id: 'aufnehmen', delay: 3000 }; if (phase === 'offen') return { id: 'weiter', delay: 2600 };
      if (phase !== 'play') return null; return state.zeigt !== null ? { id: 'gezeigt', delay: 3600 } : state.trick.length === state.n ? { id: 'einsammeln', delay: 1300 } : null;
    },

    legal(state, seat) {
      if (this.turn(state) !== seat) return []; const { phase } = state;
      if (phase === 'sec') return [{ id: 'neugeben', label: { de: 'Neu geben', en: 'Deal again' }, tone: 'gold' }, { id: 'behalten', label: { de: 'Trotzdem spielen', en: 'Play anyway' }, tone: 'muted' }];
      if (phase === 'bieten') {
        const l = LADDER[state.opt.gebote]; const out = openBids(state).map((b) => ({ id: `biete:${b}`, label: bidLabel(state.opt, b), tone: { petite: 'blue', pousse: 'blue', garde: 'gold', sans: 'red', contre: 'red' }[b], order: l.indexOf(b) + 1, ...(picksUp(b) ? {} : { info: b === 'sans' ? { de: 'Ohne Hund: Er bleibt zu, zählt am Ende aber für dich. Noch einmal tippen, um das zu bieten.', en: 'Without the dog: it stays closed but counts for you at the end. Tap again to bid this.' } : { de: 'Gegen den Hund: Er bleibt zu und zählt für die Gegner. Noch einmal tippen, um das zu bieten.', en: 'Against the dog: it stays closed and counts for the opponents. Tap again to bid this.' } }) }));
        if (!mustBid(state)) out.unshift({ id: 'pass', label: { de: 'Passen', en: 'Pass' }, tone: 'muted', pace: 0.8, order: 0 }); return out;
      }
      if (phase === 'ruf') {
        const r = callRank(state); const hand = state.hands[seat]; const group = r === 'K' ? { de: 'König rufen', en: 'Call the king of' } : r === 'Q' ? { de: 'Dame rufen', en: 'Call the queen of' } : { de: 'Reiter rufen', en: 'Call the knight of' };
        const out = ['S', 'H', 'C', 'D'].map((x) => { const own = hand.includes(`${x}${r}.0`); return { id: `ruf:${x}${r}`, icon: x, group, label: own ? { de: `${SUIT_NAMES[x].de} (deiner)`, en: `${SUIT_NAMES[x].en} (yours)` } : SUIT_NAMES[x], ...(own ? { info: { de: 'Diese Karte hast du selbst. Du spielst dann allein gegen vier, ohne dass es jemand weiß.', en: 'You hold this card yourself. You then play alone against four without anyone knowing.' } } : {}) }; });
        if (r !== 'K') out.push({ id: 'ruf:CK', label: { de: 'Eigener König: allein spielen', en: 'Your own king: play alone' }, tone: 'muted' }); return out;
      }
      if (phase === 'ablegen') {
        const { plain, trumps } = discards(state); const full = state.chosen.length === state.dog.length;
        const out = plain.concat(trumps).filter((c) => !full || state.chosen.includes(c)).map((card) => ({ id: `weg:${card}`, card, selected: state.chosen.includes(card) }));
        if (full) { out.push({ id: 'ablegen', label: { de: 'Ablegen', en: 'Put aside' }, tone: 'gold' }); if (state.opt.chelem !== 'ohne') out.push({ id: 'chelem', label: { de: 'Alle Stiche ansagen (Chelem)', en: 'Announce every trick (slam)' }, selected: state.slam, quiet: true, tone: 'red' }); }
        return out;
      }
      if (phase === 'ansage') return [{ id: 'los', label: { de: 'Losspielen', en: 'Start playing' }, tone: 'gold' }, { id: 'chelem', label: { de: 'Chelem ansagen', en: 'Announce a slam' }, tone: 'red', info: { de: 'Alle Stiche: Gelingt es, gibt es 400 Punkte extra, sonst kostet es 200. Noch einmal tippen, um das anzusagen.', en: 'Every trick: if it works you get 400 points extra, otherwise it costs 200. Tap again to announce it.' } }];
      return playable(state, seat).map((card) => ({ id: `karte:${card}`, card })).concat(claims(state, seat));
    },

    /** Zu niedrige Gebote, damit sie sich ohne Spielhilfe nicht verraten. */
    tempting(state, seat) {
      if (state.phase !== 'bieten' || state.turn !== seat) return []; const l = LADDER[state.opt.gebote]; const open = openBids(state);
      return l.filter((b) => !open.includes(b)).map((b) => ({ id: `biete:${b}`, label: bidLabel(state.opt, b), tone: 'blue', order: l.indexOf(b) + 1, why: { de: 'Du musst höher bieten als das letzte Gebot', en: 'You have to bid higher than the last bid' } }));
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(/:(.*)/);
      if (verb === 'neu' || verb === 'neugeben') { if (verb === 'neugeben') ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: 'Petit sec!', en: 'Petit sec!' } }); state.dealer = before(state); deal(state, ctx); return; }
      if (verb === 'behalten') { state.shown[seat] = [PETIT]; state.sec = null; state.phase = 'bieten'; ctx.emit({ type: 'say', seat, text: { de: 'Ich spiele trotzdem', en: 'I play anyway' } }); return; }
      if (verb === 'pass' || verb === 'biete') {
        state.bids[seat] = verb === 'pass' ? 'pass' : arg; ctx.emit(verb === 'pass' ? { type: 'say', sound: 'pass', seat, text: { de: 'Passe', en: 'Pass' } } : { type: 'say', sound: 'bid', seat, text: { de: `${NAME[arg]}!`, en: `${NAME[arg]}!` } });
        const end = seat === state.order.at(-1) || arg === 'contre'; if (end) { for (const x of state.order) state.bids[x] ||= 'pass'; bidsOver(state, ctx); } else state.turn = next(state, seat); return;
      }
      if (verb === 'ruf') { state.called = `${arg}.0`; const c = cardText(state.called); ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: `${c.de}!`, en: `The ${c.en}!` } }); if (state.taken.length) state.phase = 'ablegen'; else takeOn(state, ctx); return; }
      if (verb === 'aufnehmen') { const g = state.game.seat; state.taken = state.dog.slice(); state.hands[g].push(...state.dog); state.phase = calls(state) && !state.called ? 'ruf' : 'ablegen'; if (state.taken.includes(state.called)) ctx.emit({ type: 'say', seat: g, sound: 'announce', text: { de: 'Dann eben allein', en: 'Alone, then' } }); return; }
      if (verb === 'weg') { state.chosen = state.chosen.includes(arg) ? state.chosen.filter((c) => c !== arg) : state.chosen.concat(arg); if (state.chosen.length < state.dog.length) state.slam = false; return; }
      if (verb === 'chelem' && state.phase === 'ablegen') { state.slam = !state.slam; return; }
      if (verb === 'ablegen') { state.aside = state.chosen; state.hands[seat] = state.hands[seat].filter((c) => !state.aside.includes(c)); state.chosen = []; state.open = state.aside.filter(isTrump); ctx.emit({ type: 'sound', name: 'card' }); if (state.open.length) state.phase = 'offen'; else begin(state, ctx); return; }
      if (verb === 'weiter') { begin(state, ctx); return; }
      if (verb === 'los' || verb === 'chelem') { state.slam = verb === 'chelem'; begin(state, ctx); return; }
      if (verb === 'gezeigt') { state.zeigt = null; return; }
      if (verb === 'poignee') { const i = Number(arg); const cards = handful(state.hands[seat], sizes(state.opt, state.n)[i]); state.poignees.push({ seat, i, cards }); state.shown[seat] = cards; state.zeigt = seat; ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: `${HANDFUL[i].de}!`, en: `${HANDFUL[i].en}!` } }); return; }
      if (verb === 'misere') { state.misere.push({ seat, art: arg }); ctx.emit({ type: 'say', sound: 'announce', seat, text: arg === 'trumpf' ? { de: 'Misère, kein Trumpf!', en: 'Misère, no trumps!' } : { de: 'Misère, kein Bild!', en: 'Misère, no courts!' } }); return; }
      if (verb === 'karte') {
        const before = settled(state); state.hands[seat] = state.hands[seat].filter((c) => c !== arg); state.trick.push({ seat, card: arg }); state.log.push({ seat, card: arg }); state.turn = next(state, seat);
        if (!before && settled(state)) ctx.emit({ type: 'bonus', sound: 'pair', seat, text: seat === state.game.seat ? { de: 'Allein gegen vier!', en: 'Alone against four!' } : { de: 'Partner!', en: 'Partner!' } });
        else if (arg === PETIT && isPass(state, arg)) ctx.emit({ type: 'say', seat, text: { de: 'Mein Petit bleibt mein', en: 'My petit stays mine' } }); return;
      }
      if (verb === 'einsammeln') {
        const { trick } = state; const w = trickWinner(state, trick); const k = sum(trick, (x) => worth(x.card)); state.winners.push(w); state.trick = []; state.turn = w; ctx.emit({ type: 'trick', seat: w, value: k / 2 });
        const p = trick.find((x) => x.card === PETIT); const done = state.winners.length === state.size;
        if (done) state.phase = 'end'; const petit = done && state.opt.petitbout !== 'ohne' && tally(state).petit;
        if (petit) ctx.emit({ type: 'bonus', seat: w, text: { de: 'Petit au bout!', en: 'Petit au bout!' } }); else if (p && !isPass(state, PETIT) && p.seat !== w && settled(state) && sideOf(state, p.seat) !== sideOf(state, w)) ctx.emit({ type: 'bonus', seat: w, sound: 'truth', text: { de: 'Petit gefangen!', en: 'Petit captured!' } });
      }
    },

    /** Falsche Karte bei der Spielhilfe „Foul“: Die Seite des Fehlers verliert. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'end'; } },

    result(state) {
      if (state.phase !== 'end') return null; const { game, opt, n } = state; const m = state.hands.length; const mine = state.hands.map((_, i) => state.order.includes(i) && sideOf(state, i)); const mate = partnerOf(state); const foul = state.foul;
      const t = foul === null ? tally(state) : { pts: mine[foul] ? 111 : 112, bouts: 0, tricks: 1, petit: 0 };
      const slam = foul !== null ? '' : t.tricks === state.size ? 'ja' : t.tricks ? '' : 'gegen';
      const { won, value, lines } = settle(opt, { bid: game.bid, ...t, poignees: foul === null ? state.poignees.map((x) => x.i) : [], slam, angesagt: foul === null && state.slam });
      const share = mate === null ? n - 1 : 2; const points = state.hands.map((_, i) => (!state.order.includes(i) ? 0 : i === game.seat ? share * value : i === mate ? value : -value));
      if (foul !== null) lines.splice(0, 2, { label: { de: `{s${foul}} hat falsch gespielt`, en: `{s${foul}} played a wrong card` }, value: '✗' });
      lines.push({ label: value >= 0 ? { de: 'Von jedem Verteidiger', en: 'From each defender' } : { de: 'An jeden Verteidiger', en: 'To each defender' }, value: String(Math.abs(value)) });
      lines.push({ label: mate === null ? { de: `${s(game.seat)} gegen ${NUM.de[n - 1]}`, en: `${s(game.seat)} against ${NUM.en[n - 1]}` } : { de: `${s(game.seat)} doppelt, Partner ${s(mate)} einfach`, en: `${s(game.seat)} twice, partner ${s(mate)} once` }, value: `× ${share}` });
      for (const x of foul === null ? state.misere : []) { lines.push({ label: { de: `Misère von ${s(x.seat)}: 10 von jedem`, en: `Misère by ${s(x.seat)}: 10 from everyone` }, value: plus(10 * (n - 1)) }); for (const i of state.order) points[i] += i === x.seat ? 10 * (n - 1) : -10; }
      const name = NAME[game.bid]; const notes = [];
      if (foul === null) {
        if (state.aside.length) { const l = listText(sortHand(state.aside)); notes.push(!picksUp(game.bid) ? { de: `Im Hund lagen: ${l.de}.`, en: `The dog held: ${l.en}.` } : { de: `Abgelegt waren: ${l.de}.`, en: `Put aside: ${l.en}.` }); }
        if (state.called && mate === null) { const c = cardText(state.called); const at = state.log.some((x) => x.card === state.called) ? { de: `${s(game.seat)} hatte selbst ${c.de}`, en: `${s(game.seat)} held the ${c.en}` } : { de: `${c.de} lag im Hund`, en: `The ${c.en} was in the dog` }; notes.push({ de: `${at.de} und spielte allein gegen vier.`, en: `${at.en}, playing alone against four.` }); }
      }
      const out = {
        points, winners: state.order.filter((i) => mine[i] === won), totalSeat: game.seat, total: plus(points[game.seat]), lines, notes, nextDealer: before(state),
        title: foul !== null ? { de: `${name} ${won ? 'gewonnen' : 'verloren'} durch ein Foul`, en: `${name} ${won ? 'won' : 'lost'} by a foul` } : { de: `${name} ${won ? 'gewonnen' : 'verloren'} mit ${half(t.pts).de} Augen`, en: `${name} ${won ? 'won' : 'lost'} with ${half(t.pts).en} points` },
      };
      const aside = state.hands.map((_, i) => i).filter((i) => !state.order.includes(i)); if (aside.length) out.aside = aside;
      const lost = foul === null ? state.log.findIndex((x) => x.card === PETIT) : -1; const taker = lost < 0 ? null : state.winners[Math.floor(lost / n)]; const petit = taker != null && sideOf(state, taker) !== sideOf(state, state.log[lost].seat) && !isPass(state, PETIT) ? taker : null;   // wer die Trumpf-1 der anderen Seite gestochen hat
      if (foul === null) { const feats = state.hands.map((_, i) => [i === game.seat && won && 'spieler', state.order.includes(i) && t.petit === (mine[i] ? 1 : -1) && state.log.some((x) => x.card === PETIT && x.seat === i) && 'petit', i === game.seat && won && !picksUp(game.bid) && 'ohnehund', i === game.seat && won && t.bouts > 2 && 'oudlers', petit === i && 'gefangen'].filter(Boolean)); if (feats.some((f) => f.length)) out.feats = feats; }
      return out;
    },

    view(state, seat) {
      const { phase, game, trick, n } = state; const known = sidesFor(state, seat); const active = this.turn(state); const me = seat >= 0 && active === seat; const mine = seat >= 0 && state.order.includes(seat);
      const zones = state.hands.map((hand, i) => {
        const open = state.zeigt === i && i !== seat ? state.shown[i] : phase === 'sec' && state.sec === i && i !== seat ? [PETIT] : phase === 'neu' && state.sec === i && i !== seat ? [PETIT] : [];
        const fresh = i === seat && phase === 'ablegen' && game.seat === seat ? state.taken : [];
        const cards = i === seat ? sortHand(hand).map((c) => show(c, fresh.includes(c) ? { mark: '+', tone: 'blue' } : undefined)) : open.length ? sortHand(open).map((c) => show(c)) : kit.hide(hand.length, `h${i}-`);
        return { id: `hand${i}`, kind: 'hand', owner: i, cards, ...(i === seat ? { step: 0.33 } : {}) };
      });
      const label = { de: 'Hund', en: 'Dog' };
      if (phase === 'sec' || phase === 'bieten' || phase === 'neu' || phase === 'ansage' || (phase === 'ruf' && !state.taken.length)) zones.push({ id: 'hund', kind: 'row', label, cards: kit.hide(state.dog.length, 'hund') });
      else if (phase === 'hund') zones.push({ id: 'hund', kind: 'row', label, cards: sortHand(state.dog).map((c) => show(c)) });
      else if (game && (phase === 'ablegen' || phase === 'ruf') && seat !== game.seat) zones.push({ id: 'hund', kind: 'row', label: { de: 'Das war im Hund', en: 'This was in the dog' }, cards: sortHand(state.taken).map((c) => show(c)) });
      else if (phase === 'offen') zones.push({ id: 'weg', kind: 'row', label: { de: 'Abgelegte Trümpfe', en: 'Trumps put aside' }, cards: sortHand(state.open).map((c) => show(c)) });
      if (phase === 'play' || phase === 'end') zones.push({ id: 'stich', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });

      const seats = state.hands.map((hand, i) => {
        const badges = []; const x = { cards: hand.length, badges }; if (phase === 'play' || phase === 'end') x.tricks = state.winners.filter((w) => w === i).length;
        if (!state.order.includes(i)) { badges.push({ text: { de: 'Setzt aus', en: 'Sits out' }, tone: 'muted' }); return x; }
        if (!game) { if (state.bids[i]) badges.push(state.bids[i] === 'pass' ? { text: { de: 'Passe', en: 'Pass' }, tone: 'muted' } : { text: NAME[state.bids[i]], tone: 'gold' }); } else if (i === game.seat) badges.push({ text: { de: 'Spieler', en: 'Declarer' }, tone: 'gold' });
        else if (known[i] === true) badges.push({ text: i === seat && !settled(state) ? { de: 'Du bist Partner', en: 'You are the partner' } : { de: 'Partner', en: 'Partner' }, tone: 'gold' });
        else if (known[i] === false && state.called) badges.push({ text: { de: 'Verteidiger', en: 'Defender' }, tone: 'blue' });
        if (i === game?.seat && state.slam && phase === 'play') badges.push({ text: { de: 'Chelem', en: 'Slam' }, tone: 'red' });
        const p = state.poignees.find((y) => y.seat === i); if (p) badges.push({ text: { de: `Poignée ${p.cards.length}`, en: `Handful ${p.cards.length}` }, tone: 'green' });
        if (state.misere.some((y) => y.seat === i)) badges.push({ text: { de: 'Misère', en: 'Misère' }, tone: 'green' });
        return x;
      });

      const facts = []; let meters = []; let score = null; const open = known.every((x, i) => x !== null || !state.order.includes(i));
      if (game) {
        facts.push({ label: { de: 'Spiel', en: 'Contract' }, value: NAME[game.bid] }); facts.push({ label: { de: 'Spieler', en: 'Declarer' }, seat: game.seat });
        if (state.called) facts.push({ label: { de: 'Gerufen', en: 'Called' }, value: { de: `${SUIT_NAMES[state.called[0]].de}-${RANK_NAMES[state.called[1]].de}`, en: cardText(state.called).en }, icon: state.called[0] });
        const own = seat === game.seat && phase !== 'bieten';
        if ((phase === 'play' || phase === 'end') && open) {
          // Das Abgelegte kennt nur der Spieler, bei Garde sans und contre niemand
          const t = tally(state, phase === 'end' || (own && picksUp(game.bid))); const hold = own ? BOUTS.filter((c) => state.hands[seat].includes(c) || trick.some((x) => x.card === c && x.seat === seat)).length : 0; const b = Math.min(3, t.bouts + hold); const need = NEED[b];
          facts.push({ label: { de: 'Nötig', en: 'Needed' }, value: { de: `${need} (${b === 1 ? '1 Bout' : `${b} Bouts`})`, en: `${need} (${b === 1 ? '1 bout' : `${b} bouts`})` } });
          meters = [{ label: own && picksUp(game.bid) ? { de: 'Du mit Abgelegtem', en: 'You with cards aside' } : own ? { de: 'Du ohne Hund', en: 'You without the dog' } : { de: 'Spielerseite in Stichen', en: 'Declarer’s tricks' }, value: t.pts / 2, max: 91, goal: need, mine: mine && known[seat] === true }];
        }
        if (state.opt.wertung !== 'sockel') { const f = factor(state.opt, game.bid); score = { left: 25, right: f, op: '×', total: 25 * f, leftLabel: { de: 'Sockel', en: 'Base' }, rightLabel: { de: 'Gebot', en: 'Bid' } }; }
      } else facts.push({ label: { de: 'Nötig', en: 'Needed' }, value: { de: '56, 51, 41, 36 mit 0 bis 3 Bouts', en: '56, 51, 41, 36 with 0 to 3 bouts' } });

      const k = state.winners.length; const ok = me && (phase === 'play' || phase === 'ablegen') ? this.legal(state, seat).map((a) => a.card).filter(Boolean) : null;
      return {
        phase: phase === 'bieten' || phase === 'sec' || phase === 'neu' ? 'bieten' : phase, dealer: state.dealer, ...(seat >= 0 && !mine ? { idle: true } : {}), prompt: makePrompt(state, seat), tip: me ? tip(state, seat) : null, seats, zones, facts, score, meters,
        ...(ok ? { why: whyNot(state, seat, ok) } : {}),
        lastTrick: k ? { winner: state.winners[k - 1], cards: state.log.slice((k - 1) * n, k * n).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    /**
     * Was seat nicht kennt: pool (die Karten), others (fremde Sitze), room (Plätze je Sitz, zuletzt Hund oder Abgelegtes) und
     * may(k, karte), ob sie nach allem, was am Tisch zu sehen war, dort liegen kann. Auch ai.js rechnet damit.
     */
    unknown(x, seat) {
      const { phase, game } = x; const taker = game ? game.seat : -1;
      const others = x.order.filter((i) => i !== seat); const down = !game || phase === 'ruf' || phase === 'hund' || phase === 'ablegen' ? 'dog' : 'aside';
      const hidden = phase === 'hund' || x.taken.length ? (down === 'aside' && taker !== seat) : true;              // kennt der Sitz den Hund oder das Abgelegte?
      const pool = others.flatMap((i) => x.hands[i]).concat(hidden ? x[down] : []); const room = others.map((i) => x.hands[i].length).concat(hidden ? x[down].length : 0); const last = others.length;
      const info = knowledge(x); const only = x.hands.map((_, i) => x.shown[i].includes(EXCUSE) || (x.shown[i].length === 1 && x.shown[i][0] === PETIT)); const shy = x.opt.petitsec === 'schutz';
      const bare = x.hands.map((_, i) => x.misere.filter((y) => y.seat === i).map((y) => y.art)); const { called } = x; const kings = called && called[1] !== 'K'; const { sec } = x; if (sec !== null) only[sec] = true;
      const may = (k, c) => {
        if (k === last) { if (!x.taken.length) return c !== called || !picksUp(game.bid); if (x.open.includes(c)) return true; return c[0] !== 'T' && c[1] !== 'K' && c !== called; }
        const i = others[k]; if (x.open.includes(c)) return false; if (x.taken.includes(c)) return i === taker; const pin = x.shown.findIndex((l) => l.includes(c)); if (pin >= 0) return pin === i; const it = info[i]; if (c === PETIT && sec !== null) return i === sec;
        if (kings && c[1] === 'K' && c[0] !== 'T' && taker !== seat) return i === taker;
        if (c[0] === 'T') { if (only[i]) return false; if (bare[i].includes('trumpf')) return false; return c === EXCUSE || (shy && c === PETIT) || tarock(c) <= it.cap; }
        if (bare[i].includes('bild') && 'KQNJ'.includes(c[1])) return false; return !it.gone[c[0]];
      };
      return { others, down, hidden, pool, room, may };
    },

    /**
     * Verteilt alles, was seat nicht wissen kann, neu: fremde Hände, Hund und Abgelegtes. Beachtet Fehlfarben, die Trumpfpflicht
     * (wer nicht übertrumpft, hat keinen höheren), den offenen Hund, gezeigte Trümpfe, die Misère und die gerufene Karte.
     */
    determinize(state, seat, rng) {
      const x = copy(state); const { phase, game } = x; if (phase === 'end') return x;
      const taker = game ? game.seat : -1; if (taker !== seat) { x.chosen = []; if (phase === 'ablegen') x.slam = false; }
      const { others, down, hidden, pool, room, may } = this.unknown(x, seat); const last = others.length; const own = rng() < 0.12;
      let got = null; for (const strict of [true, false]) for (let i = 0; i < 2 && !got; i++) got = spread(pool, room, (k, c) => may(k, c) && !(strict && !own && c === x.called && others[k] === taker), rng);
      if (!got) { x.loose = true; got = spread(pool, room, () => true, rng); }                                           // kommt nur vor, wenn eine Annahme oben nicht stimmt (siehe Tests)
      others.forEach((i, k) => { x.hands[i] = got[k]; }); if (hidden) x[down] = got[last];
      if (hidden && down === 'aside' && !x.taken.length) x.dog = x.aside.slice();
      if (x.opt.petitsec === 'schutz' && phase === 'play' && !x.log.some((y) => y.card === PETIT)) { const full = x.hands.map((h, i) => h.concat(x.log.filter((y) => y.seat === i).map((y) => y.card))); const i = x.order.find((y) => isSec(full[y])); x.schutz = i === undefined ? null : i; }
      return x;
    },
  };
};
