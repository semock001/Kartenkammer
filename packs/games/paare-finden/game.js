/*
 * Paare finden. Lizenz: AGPL-3.0-only.
 *
 * Ablauf (state.phase):
 *   suchen    → state.turn dreht Karten um, state.offen nennt die Plätze, die gerade offen liegen
 *   zeigen    → sie passen nicht, alle dürfen sie sich ansehen (von selbst weiter)
 *   tauschen  → Hausregel: Die beiden wechseln noch offen die Plätze
 *   paar      → sie passen, das Paar wandert zu seinem Finder
 *   end
 *
 * state.karten[platz] ist die Karte an diesem Platz oder null. Verdeckte Karten heißen in der Ansicht nur nach ihrem
 * Platz. state.wann[platz] ist die Nummer des Aufdeckens, bei dem dort zuletzt etwas zu sehen war (−1: noch nie),
 * state.mal[platz] zählt, wie oft. Daraus macht die KI ein Gedächtnis mit Lücken. Menschen müssen es sich selbst merken.
 */
export default (kit) => {
  const { rank, suit, face, show, clone } = kit;
  const T = (de, en) => ({ de, en });
  const s = (i) => `{s${i}}`;
  const RANKS = kit.RANKS;
  const LIMIT = 300;                       // Notbremse: so viele Versuche höchstens
  const SPOTS = 16;                        // Plätze auf dem Tisch, wenn Lücken aufgefüllt werden
  const ONE = { J: ['ein Bube', 'jack'], Q: ['eine Dame', 'queen'], K: ['ein König', 'king'], A: ['ein Ass', 'ace'] };
  const joker = (c) => c[0] === 'X';
  const red = (c) => 'HD'.includes(suit(c));
  const worth = (c) => (joker(c) ? 20 : rank(c) === 'A' ? 11 : 'TJQK'.includes(rank(c)) ? 10 : Number(rank(c)));
  const size = (state) => state.gefunden.length;
  const alone = (state) => size(state) === 1;
  const pairsText = (n) => T(n === 1 ? '1 Paar' : `${n} Paare`, n === 1 ? '1 pair' : `${n} pairs`);
  const triesText = (n) => T(n === 1 ? '1 Versuch' : `${n} Versuche`, n === 1 ? '1 try' : `${n} tries`);

  /** Welche Karten liegen aus? Bei 16 und 24 kommt jeder Wert genau zweimal vor. */
  function pack(n, kind, rng) {
    if (kind === 'gleich') { const all = kit.buildDeck({ suits: kit.SUITS, ranks: RANKS, copies: 1 }); const out = []; while (out.length < n) { const [c] = all.splice(rng.int(all.length), 1); out.push(c, `${face(c)}.1`); } return out; }
    if (n === 52) return kit.buildDeck({ suits: kit.SUITS, ranks: RANKS, copies: 1 }); if (n === 32) return kit.buildDeck({ suits: kit.SUITS, ranks: RANKS.slice(5), copies: 1 });
    return RANKS.slice(13 - n / 2).flatMap((r, i) => [...(kind === 'zebra' ? ['SH', 'CD'] : ['HD', 'CS'])[i % 2]].map((x) => `${x}${r}.0`));
  }
  /** Passen zwei Karten zusammen? */
  function match(state, a, b) {
    if (joker(a) || joker(b)) return joker(a) && joker(b); if (state.art === 'gleich') return face(a) === face(b);
    return rank(a) === rank(b) && (state.art === 'wert' || (state.art === 'farbe') === (red(a) === red(b)));
  }
  const hidden = (state) => state.karten.map((c, k) => k).filter((k) => state.karten[k] && !state.offen.includes(k));
  const left = (state) => state.karten.filter(Boolean).length + state.stapel.length;
  /** Zwei offene Karten, die zusammengehören, oder null. */
  function found(state) { const { offen, karten } = state; for (let i = 0; i < offen.length; i++) for (let j = i + 1; j < offen.length; j++) if (match(state, karten[offen[i]], karten[offen[j]])) return [offen[i], offen[j]]; return null; }

  function turnOver(state, seat, k, ctx) {
    state.zug++; state.offen.push(k); state.wann[k] = state.zug; state.mal[k]++; ctx.emit({ type: 'flip' }); if (state.offen.length < 2) return; const pair = found(state);
    if (pair) {
      state.paar = pair; state.versuche[seat]++; state.folge = state.folge?.seat === seat ? { seat, n: state.folge.n + 1 } : { seat, n: 1 }; if (state.folge.n === 3) state.lauf[seat] = true; if (state.folge.n === 5) state.fuenfer = (state.fuenfer || 0) | 1 << seat; state.phase = 'paar';
      const c = state.karten[pair[0]]; ctx.emit({ type: 'say', seat, sound: 'pair', text: joker(c) ? T('Die Joker!', 'The jokers!') : T('Ein Paar!', 'A pair!') }); ctx.emit({ type: 'bonus', seat, text: '+1' });
    } else if (!state.regeln.dritte || state.offen.length > 2 || hidden(state).length === 0) { state.versuche[seat]++; state.folge = null; state.phase = 'zeigen'; ctx.emit({ type: 'sound', name: 'pass' }); }
  }
  /** Das Paar kommt weg. Auf Wunsch werden die Lücken aufgefüllt. */
  function takePair(state, ctx) {
    const seat = state.turn; const cards = state.paar.map((k) => state.karten[k]); state.gefunden[seat].push(cards[0]); state.zuletzt = { winner: seat, cards }; for (const k of state.paar) { state.karten[k] = null; if (state.stapel.length) { state.karten[k] = state.stapel.pop(); state.wann[k] = -1; state.mal[k] = 0; } }
    state.offen = []; state.paar = null; if (!left(state)) { finish(state, 'alle'); return; } relay(state, ctx); follow(state, state.regeln.weiter ? seat : (seat + 1) % size(state));
  }
  /** Liegt gerade gar kein Paar aus, wird neu gemischt und ausgelegt. */
  function relay(state, ctx) {
    if (!state.stapel.length) return; const stuck = () => { const on = state.karten.filter(Boolean); return !on.some((a, i) => on.some((b, j) => j > i && match(state, a, b))); }; if (!stuck()) return;
    const spots = state.karten.map((c, k) => k).filter((k) => state.karten[k]); const all = [...spots.map((k) => state.karten[k]), ...state.stapel]; let tries = 0;
    do { const mixed = kit.shuffle(all, ctx.rng); if (++tries > 20) { const a = mixed.pop(); const j = mixed.findIndex((c) => match(state, a, c)); const [b] = mixed.splice(j, 1); mixed.unshift(a, b); } spots.forEach((k, i) => { state.karten[k] = mixed[i]; state.wann[k] = -1; state.mal[k] = 0; }); state.stapel = mixed.slice(spots.length); } while (stuck());
    state.gemischt = true; ctx.emit({ type: 'deal' });
  }
  function follow(state, seat) { if (kit.sum(state.versuche) >= LIMIT) { finish(state, 'bremse'); return; } state.phase = 'suchen'; state.turn = seat; state.offen = []; }
  function finish(state, why) { state.phase = 'end'; state.turn = null; state.offen = []; state.grund = why; }
  function next(state) { state.gemischt = false; follow(state, (state.turn + 1) % size(state)); }

  /* ---------------------------------------------------------------- */
  /** Wonach wird gesucht, wenn diese Karte offen liegt? */
  function wanted(state, c) {
    if (joker(c)) return T('Wo liegt der andere Joker?', 'Where is the other joker?'); if (state.art === 'gleich') { const n = kit.cardName(c); return T(`Wo liegt noch einmal ${n.de}?`, `Where is the other ${n.en}?`); }
    if (state.art === 'farbe') { const x = kit.cardName(`${{ H: 'D', D: 'H', C: 'S', S: 'C' }[suit(c)]}${rank(c)}.0`); return T(`Wo liegt ${x.de}?`, `Where is the ${x.en}?`); }
    const [de, en] = ONE[rank(c)] || [`eine ${kit.RANK_NAMES[rank(c)].de}`, kit.RANK_NAMES[rank(c)].en]; if (state.art === 'zebra') return red(c) ? T(`Wo liegt ${de} in Schwarz?`, `Where is a black ${en}?`) : T(`Wo liegt ${de} in Rot?`, `Where is a red ${en}?`); return T(`Wo liegt noch ${de}?`, `Where is another ${en}?`);
  }
  function prompt(state, seat) {
    const { phase, turn, offen, karten } = state; const me = turn === seat; const who = s(turn);
    if (phase === 'end') return T('Alles gefunden!', 'All found!');
    if (phase === 'suchen') {
      if (!offen.length) return me ? T('Du bist dran: Dreh eine Karte um', 'Your turn: turn over a card') : T(`${who} dreht eine Karte um`, `${who} turns over a card`);
      if (offen.length > 1) return me ? T('Passt nicht. Eine dritte darfst du noch', 'No match. You may turn over a third one') : T(`${who} darf noch eine dritte umdrehen`, `${who} may turn over a third one`);
      return me ? wanted(state, karten[offen[0]]) : T(`${who} sucht die zweite Karte`, `${who} looks for the second card`);
    }
    if (phase === 'paar') { const [a] = state.paar.map((k) => karten[k]); const x = joker(a) ? T('die Joker', 'the jokers') : T(`ein Paar`, `a pair`); return me ? T(`Super! Du hast ${x.de} gefunden`, `Great! You found ${x.en}`) : T(`${who} hat ${x.de} gefunden`, `${who} found ${x.en}`); }
    if (phase === 'tauschen') return T('Die beiden tauschen ihre Plätze!', 'These two swap places!'); return me ? T('Passt nicht. Merk dir, was wo liegt', 'No match. Remember what is where') : T('Passt nicht. Schau gut hin!', 'No match. Watch closely!');
  }
  function tip(state, seat) {
    const { phase, turn, offen, art } = state; if (phase !== 'suchen' || turn !== seat) return state.gemischt && phase === 'suchen' ? T('Es lag kein Paar mehr aus, darum wurde neu gemischt.', 'There was no pair left on the table, so the cards were shuffled again.') : null;
    if (state.gemischt && !offen.length) return T('Es lag kein Paar mehr aus, darum wurde neu gemischt.', 'There was no pair left on the table, so the cards were shuffled again.');
    if (!offen.length && state.zug < 4) return { wert: T('Ein Paar sind zwei Karten mit gleichem Wert, die Farbe ist egal.', 'A pair is two cards of the same rank. Suits do not matter.'), farbe: T('Ein Paar hat denselben Wert, und beide sind rot oder beide schwarz.', 'A pair has the same rank, and both cards are red or both are black.'), zebra: T('Ein Paar hat denselben Wert, aber eine Karte ist rot und eine schwarz.', 'A pair has the same rank, but one card is red and one is black.'), gleich: T('Jede Karte gibt es genau zweimal. Finde ihren Zwilling.', 'Every card exists exactly twice. Find its twin.') }[art];
    return null;
  }
  const goalOf = (state) => Math.ceil(state.zahl / 2 * 2.2);      // allein: so viele Versuche sind gut

  function view(state, seat) {
    const { phase, offen, karten, paar, stapel, versuche } = state;
    const zones = [{ id: 'feld', kind: 'grid', slots: karten.length, cards: karten.map((c, k) => (!c ? null : offen.includes(k) ? show(c, { slot: k, ...(paar && !paar.includes(k) ? { dim: true } : {}) }) : { id: `?platz${k}`, face: null, slot: k })).filter(Boolean) }];
    const seats = state.gefunden.map((l) => ({ cards: 0, badges: [{ text: pairsText(l.length), tone: l.length ? 'gold' : 'muted' }] }));
    const facts = [{ label: T('Noch verdeckt', 'Still hidden'), value: pairsText(left(state) / 2) }]; if (alone(state)) facts.push({ label: T('Versuche', 'Tries'), value: T(`${versuche[0]}, Ziel ${goalOf(state)}`, `${versuche[0]}, aim for ${goalOf(state)}`) }); if (stapel.length) facts.push({ label: T('Kommen noch', 'Still to come'), value: T(`${stapel.length} Karten`, `${stapel.length} cards`) });
    return { phase, prompt: phase === 'end' && state.grund === 'bremse' ? T('Runde beendet', 'Round over') : prompt(state, seat), tip: tip(state, seat), dealer: null, seats, zones, facts, ...(state.zuletzt ? { lastTrick: { quiet: true, winner: state.zuletzt.winner, cards: state.zuletzt.cards.map((c) => show(c)) } } : {}) };
  }

  return {
    match, hidden, left, goalOf,

    setup(ctx) {
      const o = ctx.options; const n = ctx.players; const deck = [...pack(o.karten, o.paar, ctx.rng), ...(o.joker ? ['X1.0', 'X2.0'] : [])]; const cards = kit.shuffle(deck, ctx.rng); const few = !!o.nachlegen && o.karten > SPOTS; const karten = few ? cards.slice(0, SPOTS) : cards; ctx.emit({ type: 'deal' });
      const state = {
        art: o.paar, karten, stapel: few ? cards.slice(SPOTS) : [], phase: 'suchen', turn: (ctx.dealer + 1) % n, offen: [], paar: null, zuletzt: null, zug: 0, wann: karten.map(() => -1), mal: karten.map(() => 0), gemischt: false, grund: null, zahl: cards.length,
        gefunden: Array.from({ length: n }, () => []), versuche: Array(n).fill(0), folge: null, lauf: Array(n).fill(false), regeln: { weiter: !!o.weiter, dritte: !!o.dritte, tausch: !!o.tausch, zeit: o.zeit, wertung: o.wertung },
      }; relay(state, ctx); state.gemischt = false; return state;
    },

    turn: (state) => (state.phase === 'suchen' ? state.turn : null),
    auto(state) { const w = { paar: ['nehmen', 1000], zeigen: ['zudecken', { kurz: 900, normal: 1700, lang: 3200 }[state.regeln.zeit]], tauschen: ['zudecken', 1300] }[state.phase]; return w ? { id: w[0], delay: w[1] } : null; },
    legal(state, seat) { return state.phase === 'suchen' && seat === state.turn ? hidden(state).map((k) => ({ id: `platz:${k}`, card: `?platz${k}`, title: T(`Karte ${k + 1}`, `Card ${k + 1}`), tap: 'one', pace: state.offen.length ? 1.5 : 1.2 })) : []; },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':'); if (verb === 'platz') { state.gemischt = false; turnOver(state, seat, Number(arg), ctx); return; } if (verb === 'nehmen') { takePair(state, ctx); return; }
      if (state.phase === 'zeigen' && state.regeln.tausch) { const a = state.offen[0]; const b = state.offen.at(-1); for (const l of [state.karten, state.mal]) [l[a], l[b]] = [l[b], l[a]]; state.phase = 'tauschen'; ctx.emit({ type: 'sound', name: 'swap' }); return; }
      ctx.emit({ type: 'sound', name: 'slide' }); next(state);
    },

    result(state) {
      if (state.phase !== 'end') return null; const n = size(state); const sets = state.gefunden.map((l) => l.length); const byRank = state.regeln.wertung === 'wert'; const each = (c) => (byRank ? worth(c) : joker(c) ? 2 : 1); const notes = []; const feats = (i) => [state.lauf[i] && 'lauf', n > 1 && state.fuenfer >> i & 1 && 'fuenfer'];
      if (alone(state)) {
        const tries = state.versuche[0]; const goal = goalOf(state); const good = state.grund === 'alle' && tries <= goal; const pairs = state.zahl / 2; notes.push(T(`Ziel waren höchstens ${goal} Versuche. Punkte bekommst du dafür, wie oft ein Versuch ein Paar brachte.`, `The aim was ${goal} tries at most. Your points show how often a try led to a pair.`));
        return { points: [Math.round(100 * sets[0] / Math.max(1, tries))], winners: good ? [0] : [], heads: [good ? T('Geschafft!', 'You did it!') : T('Alles gefunden!', 'You found them all!')], title: good ? T(`Alle Paare in ${tries} Versuchen`, `Every pair in ${tries} tries`) : T(`${tries} Versuche, beim nächsten Mal weniger?`, `${tries} tries, fewer next time?`), pay: good ? 10 : 3, lines: [{ label: T('Gefundene Paare', 'Pairs found'), value: String(sets[0]) }, { label: T('Versuche', 'Tries'), value: String(tries) }], notes, feats: [[...feats(0), good && pairs >= 16 && tries <= pairs * 1.6 && 'elefant', good && pairs >= 12 && tries <= pairs * 2 && 'auge'].filter(Boolean)] };
      }
      const points = state.gefunden.map((l) => kit.sum(l, each)); const best = Math.max(...points); const seats = points.map((_, i) => i); const winners = seats.filter((i) => points[i] === best); const names = (w) => (winners.length < 2 ? s(winners[0]) : `${winners.slice(0, -1).map(s).join(', ')} ${w} ${s(winners.at(-1))}`);
      if (byRank) notes.push(T('Jedes Paar zählt seinen Wert: Ass 11, Bildkarten 10, Joker 20, sonst die Zahl auf der Karte.', 'Every pair counts its rank: ace 11, picture cards 10, jokers 20, otherwise the number on the card.')); else notes.push(state.gefunden.flat().some(joker) ? T('Jedes Paar bringt einen Punkt, die Joker zwei.', 'Every pair is worth one point, the jokers two.') : T('Jedes Paar bringt einen Punkt.', 'Every pair is worth one point.')); if (state.grund === 'bremse') notes.push(T(`Nach ${LIMIT} Versuchen ist Schluss.`, `The round ends after ${LIMIT} tries.`));
      const order = seats.slice().sort((a, b) => points[b] - points[a] || a - b); const text = (i) => { const p = pairsText(sets[i]); const v = triesText(state.versuche[i]); return byRank ? T(`${points[i]} Punkte, ${p.de}`, `${points[i]} points, ${p.en}`) : T(`${p.de}, ${v.de}`, `${p.en}, ${v.en}`); };
      return { points, winners, title: winners.length > 1 ? T(`Gleichstand: ${names('und')}`, `A tie: ${names('and')}`) : byRank ? T(`Die meisten Punkte: ${names('')}`, `Most points: ${names('')}`) : T(`Die meisten Paare: ${names('')}`, `Most pairs: ${names('')}`), lines: order.map((i) => ({ label: s(i), value: text(i) })), notes, feats: seats.map((i) => [...feats(i), n > 2 && sets[i] * 4 > state.zahl && 'haelfte'].filter(Boolean)) };
    },

    view,

    /* Unbekannt ist nur, was noch nie offen lag. */
    determinize(state, seat, rng) {
      const x = clone(state); const spots = [...x.karten.map((c, k) => [x.karten, k]).filter(([l, k]) => l[k] && x.wann[k] < 0), ...x.stapel.map((c, k) => [x.stapel, k])]; kit.shuffle(spots.map(([l, k]) => l[k]), rng).forEach((c, j) => { const [l, k] = spots[j]; l[k] = c; }); return x;
    },

    explain(state, seat, id) {
      const k = Number(id.split(':')[1]); const c = state.karten[k]; const seen = state.wann[k] >= 0; if (state.offen.length && seen && state.offen.some((j) => match(state, state.karten[j], c))) return T('da lag der Partner', 'that is where the partner was');
      if (!state.offen.length && seen && hidden(state).some((j) => j !== k && state.wann[j] >= 0 && match(state, state.karten[j], c))) return T('davon hast du schon beide gesehen', 'you have already seen both of these'); return seen ? T('die kennen schon alle, so verrätst du nichts Neues', 'everyone knows this one, so you give nothing away') : T('die hat noch niemand gesehen', 'nobody has seen this one yet');
    },
  };
};
