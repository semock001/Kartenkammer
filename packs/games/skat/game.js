/*
 * Skat nach der Internationalen Skatordnung (ISkO).
 *
 * Ablauf einer Runde:
 *   reizen → skat (aufnehmen oder Hand) → druecken → ansage → [kontra → re → bock → hirsch] → [tausch] → play → end
 * Passen alle oder läuft eine Ramschrunde:
 *   [grandhand] → [schieben → abgeben, dreimal] → play → end
 * Was in Klammern steht, gibt es nur mit der passenden Hausregel (state.rules).
 * Mit „Kontra bis zur eigenen ersten Karte“ liegt kontra nicht vor play, sondern mittendrin (state.back).
 *
 * Eine Partie besteht aus mehreren Runden. Der Geber ist zu dritt immer
 * Hinterhand, der Sitz links von ihm ist Vorhand. Zu viert setzt der Geber
 * aus: Das Spiel zu dritt läuft dann eingepackt weiter (ganz unten).
 * Karten sind Texte wie "HT.0" (Herz Zehn), siehe docs/PAKETFORMAT.md.
 */
export default (kit) => {
  const { suit, rank, eyes, show, hide, clone, sum, SUIT_NAMES } = kit;
  const SUITS = ['C', 'S', 'H', 'D'];

  /* ---------------------------------------------------------------- */
  /* Spielarten, Werte, Kartenreihenfolge                              */
  /* ---------------------------------------------------------------- */
  const BASE = { C: 12, S: 11, H: 10, D: 9, G: 24 };
  const NAME = {
    ...SUIT_NAMES,
    G: { de: 'Grand', en: 'Grand' }, N: { de: 'Null', en: 'Null' }, R: { de: 'Ramsch', en: 'Ramsch' },
  };
  /** Grundwert. Nach alter Zählung ist der Grand nur 20 wert und der Grand ouvert 36, dafür ohne eigene Stufe. */
  const baseOf = (rules, game, ouvert = false) => (game === 'G' && ouvert && rules.oldOpen ? 36 : game === 'G' && rules.grand20 ? 20 : BASE[game]);
  /** Nullwerte: [mit Skat, Hand, ouvert, ouvert Hand], heute und nach alter Zählung */
  const NULLS = [23, 35, 46, 59];
  const OLD_NULLS = [20, 30, 40, 60];
  const nullsOf = (rules) => (rules.oldNulls ? OLD_NULLS : NULLS);
  const REVOLUTION = 92;
  const nullValue = (rules, hand, { ouvert, revolution }) => (revolution ? REVOLUTION : nullsOf(rules)[(hand ? 1 : 0) + (ouvert ? 2 : 0)]);

  const ORDER = { 7: 0, 8: 1, 9: 2, Q: 3, K: 4, T: 5, A: 6 };
  const LOW_TEN = { 7: 0, 8: 1, 9: 2, T: 3, Q: 4, K: 5, A: 6 };          // Hausregel im Ramsch: Die Zehn steht so tief wie beim Null
  const NULL_ORDER = { 7: 0, 8: 1, 9: 2, T: 3, J: 4, Q: 5, K: 6, A: 7 };
  const JACKS = { D: 0, H: 1, S: 2, C: 3 };

  /** Alle Reizwerte: jedes Vielfache eines Grundwerts, das ein Spiel wert sein kann, und die Nullwerte. */
  const ladder = (rules) => {
    const set = new Set(nullsOf(rules));
    // Mit einer angesagten Spitze kann jedes Spiel eine Stufe mehr wert sein.
    const more = rules.spitze ? 1 : 0;
    for (const s of SUITS) for (let k = 2; k <= 18 + more; k++) set.add(BASE[s] * k);
    for (let k = 2; k <= 11 + more; k++) set.add(baseOf(rules, 'G') * k);
    if (rules.oldOpen) for (let k = 7; k <= 10 + more; k++) set.add(36 * k);
    if (rules.revolution) set.add(REVOLUTION);
    return [...set].sort((a, b) => a - b);
  };
  const LADDERS = {};
  const nextBid = (state, value = state.bid.value) => {
    const { rules } = state;
    const list = LADDERS[`${rules.grand20}${rules.spitze}${rules.revolution}${!!rules.oldNulls}${!!rules.oldOpen}`] ||= ladder(rules);
    return list.find((b) => b > value) ?? null;
  };

  /** Farbgruppe einer Karte: 'T' ist Trumpf, sonst die Farbe. */
  const group = (card, game) => {
    if (game === 'N') return suit(card);
    return rank(card) === 'J' || suit(card) === game ? 'T' : suit(card);
  };

  /** Stärke im Stich. -1: kann nicht stechen. */
  const power = (game, order = ORDER) => (card, lead) => {
    if (game === 'N') return suit(card) === suit(lead) ? NULL_ORDER[rank(card)] : -1;
    if (rank(card) === 'J') return 200 + JACKS[suit(card)];
    if (suit(card) === game) return 100 + order[rank(card)];
    return group(lead, game) === suit(card) ? order[rank(card)] : -1;
  };
  const lowTen = (state) => state.game === 'R' && !!state.rules.lowTen;
  const strength = (state) => power(state.game, lowTen(state) ? LOW_TEN : ORDER);

  function playable(state, seat) {
    const hand = state.hands[seat];
    if (!state.trick.length) return hand;
    const lead = group(state.trick[0].card, state.game);
    const must = hand.filter((c) => group(c, state.game) === lead);
    return must.length ? must : hand;
  }

  /* ---------------------------------------------------------------- */
  /* Sitze                                                             */
  /* ---------------------------------------------------------------- */
  const forehand = (state) => (state.dealer + 1) % 3;
  const position = (state, seat) => (seat - state.dealer + 2) % 3;
  const POSITION = [
    { de: 'Vorhand', en: 'Forehand' }, { de: 'Mittelhand', en: 'Middlehand' }, { de: 'Hinterhand', en: 'Rearhand' },
  ];
  const defenders = (state) => [0, 1, 2].map((i) => (forehand(state) + i) % 3).filter((s) => s !== state.declarer);
  const mateOf = (state, seat) => defenders(state).find((s) => s !== seat);
  const skatEyes = (state) => sum(state.skat, eyes);

  /* ---------------------------------------------------------------- */
  /* Spitzen und Spielwert                                             */
  /* ---------------------------------------------------------------- */
  const trumpRun = (game) => {
    const jacks = SUITS.map((s) => `${s}J.0`);
    return game === 'G' ? jacks : jacks.concat(['A', 'T', 'K', 'Q', '9', '8', '7'].map((r) => `${game}${r}.0`));
  };

  /**
   * Spitzen: Trümpfe ohne Lücke ab Kreuz-Bube, die der Alleinspieler hat
   * („mit“) oder die ihm fehlen („ohne“). owner(card): true, false oder
   * null = unbekannt. Beim ersten Unbekannten hört die Zählung auf, das
   * Ergebnis ist dann eine Untergrenze.
   */
  function matadors(game, owner) {
    const run = trumpRun(game);
    const first = owner(run[0]);
    if (first === null) return { with: null, n: 1, exact: false };
    let n = 1;
    while (n < run.length && owner(run[n]) === first) n++;
    return { with: first, n, exact: n === run.length || owner(run[n]) !== null };
  }

  const isOpen = (state) => !!state.game && state.ann.ouvert;

  /** Spitze: der kleinste Trumpf, der den letzten Stich holen soll. Ohne Trumpf (Null) gibt es keine. */
  const lowTrump = (game) => (game === 'G' ? 'DJ.0' : `${game}7.0`);
  const canSpitze = (state, game) => state.rules.spitze && !!game && game !== 'N' && state.hands[state.declarer].includes(lowTrump(game));
  /** Hat der kleinste Trumpf den letzten Stich geholt? */
  const spitzeMade = (state) => sum(state.tricks) === 10 && state.last?.winner === state.declarer
    && state.last.cards.some((x) => x.seat === state.declarer && x.card === lowTrump(state.game));

  /** Was weiß ein Sitz über den Besitz einer Karte? Grundlage der Wertanzeige. */
  function ownerSeenBy(state, seat) {
    const { declarer } = state;
    const mine = new Set(state.played[declarer]);
    const yours = new Set();
    if (seat === declarer || isOpen(state) || state.phase === 'end') state.hands[declarer].forEach((c) => mine.add(c));
    if ((seat === declarer && !state.hand) || state.phase === 'end') state.skat.forEach((c) => mine.add(c));
    for (const s of [0, 1, 2]) {
      if (s === declarer) continue;
      state.played[s].forEach((c) => yours.add(c));
      if (s === seat || state.phase === 'end') state.hands[s].forEach((c) => yours.add(c));
    }
    // Ohne Handspiel kennt der Alleinspieler alle zwölf Karten: Was ihm fehlt, haben die Gegner.
    const sure = seat === declarer && !state.hand ? false : null;
    return (card) => (mine.has(card) ? true : yours.has(card) ? false : sure);
  }

  /** Spitzen, wenn genau diese Karten dem Alleinspieler gehören. */
  const exactRun = (cards, game) => matadors(game, (c) => cards.includes(c));

  /** Gewinnstufen als Liste [Text, Anzahl]. Die Summe ist der Faktor zum Grundwert. */
  function levels(run, { hand, ann, schneider, schwarz, oldOpen = false }) {
    const out = [[run.with === null
      ? { de: 'mit oder ohne 1', en: 'with or without 1' }
      : { de: `${run.with ? 'mit' : 'ohne'} ${run.n}`, en: `${run.with ? 'with' : 'without'} ${run.n}` }, run.n]];
    out.push([{ de: 'Spiel', en: 'Game' }, 1]);
    if (hand) out.push([{ de: 'Hand', en: 'Hand' }, 1]);
    // Angesagte Stufen zählen auch dann, wenn sie nicht erreicht wurden (ISkO 2.5.7).
    if (schneider || ann.schneider) out.push([{ de: 'Schneider', en: 'Schneider' }, 1]);
    if (ann.schneider) out.push([{ de: 'Schneider angesagt', en: 'Schneider announced' }, 1]);
    if (schwarz || ann.schwarz) out.push([{ de: 'Schwarz', en: 'Schwarz' }, 1]);
    if (ann.schwarz) out.push([{ de: 'Schwarz angesagt', en: 'Schwarz announced' }, 1]);
    if (ann.ouvert && !oldOpen) out.push([{ de: 'Ouvert', en: 'Ouvert' }, 1]);
    if (ann.spitze) out.push([{ de: 'Spitze angesagt', en: 'Spitze announced' }, 1]);
    return out;
  }
  const factor = (list) => sum(list, (x) => x[1]);

  /** Endabrechnung eines normalen Spiels (nicht Ramsch, nicht eingepasst). */
  function settle(state) {
    const { declarer, game, hand, ann, kontra, rules, gift } = state;
    const bid = state.bid.value;
    const taken = state.tricks[declarer];
    // Nach alter Zählung kostet ein verlorenes Handspiel nur den einfachen Wert.
    const lose = hand && rules.handEinfach ? -1 : -2;
    // Spielhilfe „Foul“: Wer falsch bedient, verliert sofort für seine Seite, ohne Schneider und Schwarz.
    const foul = state.foul ?? null;
    const free = foul !== null && foul !== declarer;
    const given = !!gift?.done || free;
    if (game === 'N') {
      const won = foul === null ? taken === 0 : free;
      const value = nullValue(rules, hand, ann);
      return { won, base: value, factor: 1, value, steps: [], overbid: false, own: null, given, lose, points: value * kontra * (won ? 1 : lose) };
    }
    const base = baseOf(rules, game, ann.ouvert);
    const own = state.eyes[declarer] + skatEyes(state);
    const cards = state.played[declarer].concat(state.hands[declarer], state.skat);
    // Geschenkt zählt einfach gewonnen. Nur was angesagt oder schon erreicht war, kommt dazu.
    const steps = levels(exactRun(cards, game), {
      hand, ann, oldOpen: rules.oldOpen && game === 'G', schneider: foul === null && (own >= 90 || (!given && own <= 30)), schwarz: foul === null && !given && (taken === 10 || taken === 0),
    });
    const noSpitze = !given && !!ann.spitze && !spitzeMade(state);
    const refused = !!gift?.must && own < 90;
    const missed = !given && ((ann.schwarz ? taken < 10 : ann.schneider ? own < 90 : false) || noSpitze || refused);
    let f = factor(steps);
    let won = given || (foul === null && own >= 61 && !missed);
    const overbid = base * f < bid;
    if (overbid) { won = free; f = Math.ceil(bid / base); }
    const value = base * f;
    return { won, base, factor: f, value, steps, overbid, missed, noSpitze, refused, own, given, lose, points: value * kontra * (won ? 1 : lose) };
  }

  /* ---------------------------------------------------------------- */
  /* Bockrunden, Ramschrunden und Pott                                 */
  /* ---------------------------------------------------------------- */
  // state.queue ist die Warteschlange: [{ kind: 'bock' | 'ramsch', left, size }].
  // Der erste Eintrag gilt gerade. Sie wandert mit carry in die nächste Runde.
  const stake = (state) => (state.queue[0]?.kind === 'bock' ? 2 : 1);

  /** Was löst dieses Spiel aus? Höchstens eine Bockrunde, auch wenn mehreres zusammenkommt. */
  function bockCause(state, r, points) {
    if (!state.rules.bock || !r || state.foul != null) return null;
    if (r.own === 60 && !r.given) return { de: '60 zu 60', en: '60 to 60' };
    if (!r.won && state.kontra > 1) return { de: 'Kontra gewonnen', en: 'Double succeeded' };
    if (!r.won && state.game === 'G') return { de: 'Grand verloren', en: 'Grand lost' };
    if (!state.rules.moreBock) return null;
    if (state.kontra > 2) return { de: 'Spiel mit Re', en: 'Redoubled game' };
    if (!r.won && r.own !== null && r.own <= 30) return { de: 'Alleinspieler im Schneider', en: 'Declarer schneidered' };
    const score = state.totals[state.declarer] + points[state.declarer];
    return /^-?(\d)\1\1+$/.test(String(score)) ? { de: `Schnapszahl ${score}`, en: `Repdigit ${score}` } : null;
  }

  /** Besondere Erfolge des Alleinspielers (paket.json, feats). */
  function honours(state, r) {
    if (!r?.won || (state.foul ?? null) !== null) return [];
    return [state.game === 'G' && 'grand', state.game === 'N' && state.ann.ouvert && 'ouvert', state.game !== 'N' && state.tricks[state.declarer] === 10 && 'schwarz', state.game !== 'N' && r.own >= 90 && 'schneider', state.hand && 'hand'].filter(Boolean);
  }

  /**
   * Pott: Jedes verlorene Spiel zahlt ein, auch der Ramsch. Ein gewonnener Grand räumt ihn ab.
   * Der Einsatz verdoppelt sich in der Bockrunde nicht. Liefert, was danach im Pott liegt.
   */
  function kitty(state, out, r) {
    const { rules, declarer } = state;
    const before = state.pot || 0;
    if (!rules.pott || state.game === null) return before;
    const won = r?.won && state.game === 'G';
    const payers = declarer === null ? [0, 1, 2].filter((s) => out.points[s] < 0) : r.won ? [] : [declarer];
    for (const s of payers) out.points[s] -= rules.pott;
    if (won) out.points[declarer] += before;
    const move = won ? before : -rules.pott;
    if (payers.length || (won && before)) {
      out.lines = out.lines.concat(won ? { label: { de: 'Grand gewonnen: Der Pott gehört dir', en: 'Grand won: the pot is yours' }, value: `+ ${before}` } : { label: payers.length > 1 ? { de: 'Jeder Verlierer zahlt in den Pott', en: 'Each loser pays into the pot' } : { de: 'In den Pott', en: 'Into the pot' }, value: `− ${rules.pott}` });
      if (out.total !== undefined) out.total = String(Number(out.total) + move);
    }
    return won ? 0 : before + rules.pott * payers.length;
  }

  /** Verdoppelt in der Bockrunde, rückt die Warteschlange weiter und beendet den Bierlachs am Ziel. */
  function closing(state, out, r) {
    const { rules, queue, table } = state;
    const feats = honours(state, r); if (feats.length) out.feats = [0, 1, 2].map((s) => (s === state.declarer ? feats : []));
    if (stake(state) > 1) out.points = out.points.map((p) => p * 2);
    // Im Bierlachs endet die Partie, sobald einer das Ziel erreicht, auch wenn die anderen gleichauf liegen.
    if (rules.bierlachs && out.points.some((p, s) => p < 0 && state.totals[s] + p <= -rules.bierlachs)) out.matchOver = true;
    const pot = kitty(state, out, r);
    if (rules.pott) {
      out.carry = { pot };
      if (state.final && pot) out.notes = (out.notes || []).concat({ de: `Im Pott bleiben ${pot} Punkte liegen, sie verfallen.`, en: `${pot} points stay in the pot and are lost.` });
    }
    if (!rules.bock && !rules.mustRamsch) return out;
    const next = clone(queue);
    // Ein Grand Hand ersetzt in der Ramschrunde keinen Ramsch: Derselbe Geber gibt noch einmal.
    const again = state.forced && state.game !== 'R';
    if (again) out.nextDealer = state.dealer;
    else if (next.length && --next[0].left === 0) next.shift();
    const cause = bockCause(state, r, out.points);
    const waits = next.length > 0;                             // Es läuft noch etwas, die neue Runde hängt sich hinten an
    if (cause) {
      const last = next[next.length - 1];
      if (last?.kind === 'bock') { last.left += table; last.size += table; } else next.push({ kind: 'bock', left: table, size: table });
      if (rules.ramschrunde) next.push({ kind: 'ramsch', left: table, size: table });
    }
    // Pflichtramsch: Ein verlorener Grand Hand bringt eine Ramschrunde, sofern nicht schon die Bockrunde eine mitbringt
    const must = !!rules.mustRamsch && !!r && !r.won && state.game === 'G' && state.hand && state.foul == null && !(cause && rules.ramschrunde);
    if (must) {
      const last = next[next.length - 1];
      if (last?.kind === 'ramsch') { last.left += table; last.size += table; } else next.push({ kind: 'ramsch', left: table, size: table });
    }
    out.carry = { ...out.carry, queue: next };
    if (state.final || out.matchOver) return out;
    out.notes = (out.notes || []).slice();
    if (cause) out.notes.push({ de: `${cause.de}: ${waits ? 'Hinten kommt' : 'Jetzt kommt'} eine Bockrunde${waits ? ' dazu' : ''}, ${table} Spiele zählen doppelt.`, en: `${cause.en}: a Bock round ${waits ? 'is added at the end' : 'comes next'}, ${table} games count double.` });
    if (must) out.notes.push({ de: `Grand Hand verloren: ${next.length > 1 || again ? 'Hinten kommt' : 'Jetzt kommt'} eine Ramschrunde${next.length > 1 || again ? ' dazu' : ''}, ${table} Spiele.`, en: `Grand Hand lost: a Ramsch round ${next.length > 1 || again ? 'is added at the end' : 'comes next'}, ${table} games.` });
    if (again) out.notes.push({ de: 'Der Ramsch wird nachgeholt, derselbe Geber gibt noch einmal.', en: 'The Ramsch is still to be played, the same dealer deals again.' });
    else if (!must && next[0]?.kind === 'ramsch' && next[0].left === next[0].size) out.notes.push({ de: `Als Nächstes kommt die Ramschrunde, ${next[0].size} Spiele Ramsch.`, en: `The Ramsch round comes next, ${next[0].size} games of Ramsch.` });
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Blatt einschätzen: Hinweis beim Reizen, nur aus der eigenen Hand   */
  /* ---------------------------------------------------------------- */
  // Kleine Faustformel für die Gewinnchance nach dem Skat. Die Gewichte stammen
  // aus rund 12 000 durchgerechneten Blättern.
  const odds = (list) => 1 / (1 + Math.exp(-sum(list, ([weight, amount]) => weight * amount)));

  function chances(cards, first) {
    const has = (f) => (cards.includes(`${f}.0`) ? 1 : 0);
    const jacks = sum(SUITS, (s) => has(`${s}J`));
    const length = (s) => cards.filter((c) => suit(c) === s && rank(c) !== 'J').length;
    const out = {};
    for (const t of SUITS) {
      const side = SUITS.filter((s) => s !== t);
      out[t] = odds([
        [-8.83, 1], [1.55, jacks + length(t)], [0.69, has('CJ')], [0.45, has('SJ')], [0.24, has(`${t}A`) + has(`${t}T`)],
        [0.82, sum(side, (s) => has(`${s}A`))], [0.32, sum(side, (s) => has(`${s}A`) * has(`${s}T`))], [0.17, side.filter((s) => !length(s)).length],
      ]);
    }
    out.G = odds([
      [-5.02, 1], [1.25, jacks], [0.9, has('CJ')], [1.09, sum(SUITS, (s) => has(`${s}A`))], [0.69, sum(SUITS, (s) => has(`${s}A`) * has(`${s}T`))],
      [-0.15, sum(SUITS, (s) => (has(`${s}A`) ? 0 : length(s)))], [0.24, first ? jacks : 0],
    ]);
    // Null: Wie viele fremde Karten liegen zu viel unter den eigenen?
    let low = 0;
    let worst = 0;
    for (const s of SUITS) {
      const gaps = cards.filter((c) => suit(c) === s).map((c) => NULL_ORDER[rank(c)]).sort((a, b) => a - b).map((r, k) => Math.max(0, r - 2 * k));
      low += sum(gaps.slice(0, 2));
      worst += Math.max(0, ...gaps);
    }
    out.N = odds([[0.51, 1], [-0.23, low], [0.05, worst]]);
    return out;
  }

  /** Bis wohin trägt das Blatt? { limit, game, run, good } oder null, wenn es zu schwach ist. */
  function hint(cards, first, rules) {
    const p = chances(cards, first);
    for (const least of [0.62, 0.45]) {
      let best = null;
      for (const g of [...SUITS, 'G', 'N']) {
        if (p[g] < least) continue;
        const run = g === 'N' ? null : exactRun(cards, g);
        const limit = run ? baseOf(rules, g) * (run.n + 1) : nullsOf(rules)[0];
        if (!best || limit > best.limit) best = { limit, game: g, run, good: least > 0.6 };
      }
      if (best) return best;
    }
    return null;
  }

  /* ---------------------------------------------------------------- */
  /* Sortieren                                                         */
  /* ---------------------------------------------------------------- */
  const RED = { H: true, D: true };
  const permutations = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((p) => [x, ...p])));

  /** Trumpf zuerst, dann Farben möglichst abwechselnd schwarz und rot. game null: Buben, dann Farben. */
  function sortHand(cards, game, order) {
    const kind = game || 'G';
    const groups = {};
    for (const c of cards) (groups[group(c, kind)] ||= []).push(c);
    const p = power(kind, order);
    for (const g in groups) groups[g].sort((a, b) => p(b, b) - p(a, a));
    const present = SUITS.filter((s) => groups[s]);
    let best = present;
    let bestClash = Infinity;
    for (const order of permutations(present)) {
      let clash = 0;
      let before = groups.T && BASE[kind] && kind !== 'G' ? !!RED[kind] : null;
      for (const s of order) { if (before === !!RED[s]) clash++; before = !!RED[s]; }
      if (clash < bestClash) { best = order; bestClash = clash; }
    }
    return (groups.T || []).concat(...best.map((s) => groups[s]));
  }

  /* ---------------------------------------------------------------- */
  /* Ansage                                                            */
  /* ---------------------------------------------------------------- */
  const noDraft = () => ({ game: null, schneider: false, schwarz: false, ouvert: false });

  /** „Herz Hand, Schneider angesagt“ */
  function gameName(game, hand, ann) {
    const n = NAME[game];
    if (game === 'R') return n;
    if (ann.spitze) { const x = gameName(game, hand, { ...ann, spitze: false }); return { de: `${x.de}${ann.schneider && !ann.ouvert ? ' und' : ' mit'} Spitze`, en: `${x.en}${ann.schneider && !ann.ouvert ? ' and' : ' with'} Spitze` }; }
    if (ann.revolution) return { de: 'Revolution', en: 'Revolution' };
    const de = n.de + (hand ? ' Hand' : '');
    const en = n.en + (hand ? ' Hand' : '');
    if (game === 'N') return ann.ouvert ? { de: `Null ouvert${hand ? ' Hand' : ''}`, en: `Null Ouvert${hand ? ' Hand' : ''}` } : { de, en };
    if (ann.ouvert) return { de: `${de} ouvert`, en: `${en} Ouvert` };
    if (ann.schwarz) return { de: `${de}, Schwarz angesagt`, en: `${en}, Schwarz announced` };
    if (ann.schneider) return { de: `${de}, Schneider angesagt`, en: `${en}, Schneider announced` };
    return { de, en };
  }

  /** Muss Null offen gespielt werden, damit es den Reizwert erreicht? */
  const nullNeedsOpen = (state) => nullValue(state.rules, state.hand, {}) < state.bid.value;
  /** Hoch gereizt trägt nur noch die Revolution. Es gibt sie nur aus der Hand. */
  const canRevolt = (state) => state.rules.revolution && state.hand;
  const nullNeedsRevolution = (state) => canRevolt(state) && nullValue(state.rules, true, { ouvert: true }) < state.bid.value;
  const nullPossible = (state) => nullValue(state.rules, state.hand, { ouvert: true, revolution: canRevolt(state) }) >= state.bid.value;

  /** Wert eines Entwurfs, soweit der Alleinspieler ihn kennt. Beim Handspiel ist der Skat unbekannt. */
  function draftValue(state, draft) {
    const { declarer, hand } = state;
    if (draft.game === 'N') { const v = nullValue(state.rules, hand, draft); return { base: v, factor: 1, value: v, max: v }; }
    const cards = state.played[declarer].concat(state.hands[declarer], hand ? [] : state.skat);
    const old = state.rules.oldOpen && draft.game === 'G';           // Grand ouvert nach alter Zählung hat keine Stufe für Ouvert
    const steps = (n, all) => n + 1 + (hand ? 1 : 0)
      + (draft.schneider ? 2 : all ? 1 : 0) + (draft.schwarz ? 2 : all ? 1 : 0) + (draft.ouvert && !old ? 1 : 0) + (draft.spitze ? 1 : 0);
    const base = baseOf(state.rules, draft.game, draft.ouvert);
    let low = exactRun(cards, draft.game).n;
    let high = low;
    if (hand) {
      // Zwei unbekannte Karten im Skat können Lücken schließen („mit“) oder eine Kette beenden („ohne“).
      const run = trumpRun(draft.game);
      const has = run.map((c) => cards.includes(c));
      const reach = (value, spare) => { let n = 0; let left = spare; while (n < run.length && (has[n] === value || (left > 0 && !has[n] && left--))) n++; return n; };
      if (has[0]) high = reach(true, 2);
      else { high = Math.max(low, reach(true, 2)); low = 1; }
    }
    return { base, factor: steps(low, false), value: base * steps(low, false), max: base * steps(high, true), likely: base * steps(high, false) };
  }

  /** Warnung vor dem Überreizen, nur mit dem Wissen des Alleinspielers. */
  function overbidNote(state, draft) {
    const bid = state.bid.value;
    if (!draft.game || draft.game === 'N') return null;
    const v = draftValue(state, draft);
    const n = NAME[draft.game];
    if (v.max < bid) return { de: `Achtung: ${n.de} ist sicher überreizt, höchstens ${v.max} bei Reizwert ${bid}`, en: `Careful: ${n.en} is certain to be overbid, ${v.max} at most against your bid of ${bid}` };
    if (v.likely < bid) return { de: `Achtung: ${n.de} zählt nur ${v.likely}, gereizt sind ${bid}. Dafür brauchst du Schneider oder Schwarz`, en: `Careful: ${n.en} is only worth ${v.likely} against your bid of ${bid}. You would need Schneider or Schwarz` };
    return null;
  }

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                            */
  /* ---------------------------------------------------------------- */
  function startPlay(state, ctx) {
    if (state.back != null) {                                        // Kontra kam mitten im ersten Stich: dort geht es weiter
      state.phase = 'play';
      state.turn = state.back;
      state.back = null;
      return;
    }
    if (isOpen(state)) ctx.emit({ type: 'flip' });
    // Revolution: Die Alleinspielerkarten liegen offen, jetzt sortieren die Gegenspieler ihre zwanzig Karten.
    if (state.ann.revolution && !state.swap) {
      state.swap = { asked: 0, pick: null, n: 0 };
      state.phase = 'tausch';
      state.turn = defenders(state)[0];
      return;
    }
    state.phase = 'play';
    state.turn = forehand(state);
  }

  /** Wer bei 18 gepasst hat, darf mit der Hausregel kein Kontra geben. Beim Grand Hand statt Ramsch hat niemand gelauert, dort dürfen alle. */
  const mayKontra = (state) => defenders(state).filter((s) => !state.rules.kontra18 || state.instead || !state.bid.shy[s]);
  /** Hausregel: Kontra geht, solange man selbst noch keine Karte gespielt hat. */
  const canKontra = (state, seat) => !!state.rules.late && state.allowKontra && state.phase === 'play' && state.kontra === 1 && state.declarer !== null
    && state.trick.length < 3 && mayKontra(state).includes(seat) && !state.played[seat].length;
  function askKontra(state, ctx) {
    const next = state.allowKontra && !state.rules.late ? mayKontra(state)[state.asked] : undefined;
    if (next === undefined) { startPlay(state, ctx); return; }
    state.phase = 'kontra';
    state.turn = next;
  }

  /* --- Ramsch: erst Grand Hand anbieten, dann schieben, dann spielen --- */
  function startRamsch(state, ctx) {
    state.game = 'R';
    ctx.emit({ type: 'say', sound: 'announce', seat: forehand(state), text: state.forced ? { de: 'Ramschrunde!', en: 'Ramsch round!' } : { de: 'Dann Ramsch!', en: 'Ramsch it is!' } });
    if (state.rules.grandHand) askRound(state, 'grandhand'); else startPush(state, ctx);
  }
  function startPush(state, ctx) {
    if (state.rules.schieben) askRound(state, 'schieben'); else startPlay(state, ctx);
  }
  function askRound(state, phase) { state.phase = phase; state.asked = 0; state.turn = forehand(state); }
  /** Der Nächste in der Runde, ab Vorhand. false: Alle drei waren dran. */
  function askNext(state) {
    if (state.asked === 2) return false;
    state.asked += 1;
    state.turn = (state.turn + 1) % 3;
    return true;
  }
  function pushNext(state, ctx) {
    if (askNext(state)) state.phase = 'schieben'; else startPlay(state, ctx);
  }
  /** Jeder, der ungesehen schiebt, verdoppelt den Ramsch. */
  const pushFactor = (state) => 2 ** (state.push?.blind.length || 0);

  /** Darf dieser Gegenspieler das Spiel gerade verloren geben? Je Runde einmal, ab dem zweiten Stich. */
  function canGive(state, seat) {
    const { rules, phase, game, gift, declarer, tricks } = state;
    if (!rules.schenken || phase !== 'play' || game === 'R' || declarer === null || seat === declarer || seat < 0) return false;
    if (gift.used.includes(seat) || gift.must || state.trick.length === 3 || sum(tricks) < 1 || sum(tricks) > 8) return false;
    return game === 'N' || sum(defenders(state), (s) => state.eyes[s]) < 60;
  }

  function winBid(state, seat) {
    state.declarer = seat;
    state.phase = 'skat';
    state.turn = seat;
  }

  function afterPass(state, survivor, ctx) {
    const bid = state.bid;
    if (bid.stage === 1) {
      Object.assign(bid, { stage: 2, speaker: (state.dealer + 3) % 3, listener: survivor, ask: 'say' });
      state.turn = bid.speaker;
    } else if (bid.stage === 2 && bid.value === 0) {
      Object.assign(bid, { stage: 3, speaker: survivor, listener: null, ask: 'say' });
      state.turn = survivor;
    } else if (bid.stage === 2) winBid(state, survivor);
    else if (state.ramsch) startRamsch(state, ctx);
    else if (state.rules.redeal) {
      ctx.emit({ type: 'say', sound: 'slide', seat: state.dealer, text: { de: 'Neu geben!', en: 'Deal again!' } });
      ctx.emit({ type: 'deal' });
      Object.assign(state, dealt(kit.shuffle(state.hands.flat().concat(state.skat).sort(), ctx.rng), state.dealer));
    } else state.phase = 'end';
  }

  /** Karten austeilen und mit dem Reizen beginnen. Der Rest des Zustands ist da noch leer. */
  function dealt(cards, dealer) {
    const v = (dealer + 1) % 3;
    const m = (dealer + 2) % 3;
    return {
      turn: m, hands: [0, 1, 2].map((s) => cards.slice(s * 10, s * 10 + 10)), skat: cards.slice(30),
      bid: { value: 0, stage: 1, speaker: m, listener: v, ask: 'say', said: [null, null, null], top: [0, 0, 0], shy: [false, false, false] },
    };
  }

  /** Mehr als zehn Tausche braucht keine Umverteilung von zweimal zehn Karten. */
  const SWAPS = 10;
  function giveGame(state, ctx) {
    state.gift.done = true;
    state.phase = 'end';
    ctx.emit({ type: 'flip' });
  }

  const T = {
    pass: { de: 'Passe', en: 'Pass' },
    chooseGame: { de: 'Welches Spiel?', en: 'Which game?' },
    extra: { de: 'Zusätzlich ansagen', en: 'Also announce' },
    ouvert: { de: 'Ouvert (Karten offen)', en: 'Ouvert (cards open)' },
  };
  const KONTRA = {
    2: { de: 'Kontra', en: 'Doubled' }, 4: { de: 'Kontra und Re', en: 'Doubled and redoubled' },
    8: { de: 'Kontra, Re und Bock', en: 'Double, redouble and Bock' }, 16: { de: 'Kontra, Re, Bock und Hirsch', en: 'Double, redouble, Bock and Hirsch' },
  };

  const three = {
    setup(ctx) {
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
      const dealer = ctx.dealer;
      const on = (id) => !!ctx.options[id];
      const bierlachs = Number(ctx.options.bierlachs) || 0;
      const rules = {
        schieben: on('schieben'), grandHand: on('grandhand'), bock: on('bock'), ramschrunde: on('bock') && on('ramschrunde'),
        hirsch: on('hirsch'), kontra18: on('kontra18'), bierlachs, spitze: on('spitze'), schenken: on('schenken'),
        revolution: on('revolution'), grand20: on('grand20'), handEinfach: on('handeinfach'),
        // Was unten steht, fehlt in älteren Spielständen. Ohne Angabe gilt die übliche Regel.
        oldNulls: ctx.options.nullwerte === 'alt', oldOpen: on('ouvertalt'), pott: bierlachs ? 0 : Number(ctx.options.pott) || 0,
        redeal: ctx.options.einpassen === 'neu', skatTo: ctx.options.ramschskat || 'letzter', plainVirgin: ctx.options.jungfrau === false,
        sweep: ctx.options.durchmarsch || 'stiche', lowTen: on('ramschzehn'), jacksToo: on('bubenschieben'), mustRamsch: on('pflichtramsch'),
        late: ctx.options.kontrawann === 'karte', moreBock: on('bock') && ctx.options.bockanlass === 'viele',
      };
      const queue = rules.bock || rules.mustRamsch ? clone(ctx.carry?.queue || []) : [];
      ctx.emit({ type: 'deal' });
      const state = {
        phase: 'reizen', dealer, ...dealt(cards, dealer),
        // Im Bierlachs zählen nur die Spielwerte, die Turnierpunkte fallen weg.
        seeger: ctx.options.wertung !== 'isko' && !bierlachs, ramsch: !!ctx.options.ramsch, allowKontra: !!ctx.options.kontra,
        rules, queue, forced: queue[0]?.kind === 'ramsch', table: ctx.table || ctx.players,
        totals: ctx.totals ? ctx.totals.slice(0, 3) : [0, 0, 0], final: !ctx.goal && ctx.round >= ctx.rounds,
        pot: rules.pott ? ctx.carry?.pot || 0 : 0,
        declarer: null, hand: false, pick: [], fresh: [], draft: noDraft(),
        game: null, ann: { schneider: false, schwarz: false, ouvert: false }, kontra: 1, kontraBy: null, asked: 0,
        back: null,                                              // spätes Kontra: Wer war im Stich gerade dran?
        trick: [], tricks: [0, 0, 0], eyes: [0, 0, 0], played: [[], [], []], voids: [[], [], []], last: null,
        instead: false,                                          // Grand Hand statt Ramsch
        push: { blind: [], took: [], laid: [[], [], []] },       // Schieberamsch: wer ungesehen schob, wer aufnahm, was er weitergab
        swap: null,                                              // Revolution: Tausch der Gegenspieler
        gift: { used: [], back: null, must: false, done: false }, // Schenken
      };
      if (state.forced) startRamsch(state, ctx);
      return state;
    },

    explain,

    turn: (state) => (state.phase === 'end' ? null : state.turn),

    auto: (state) => (state.trick.length === 3 ? { id: 'collect', delay: 1200 } : null),

    legal(state, seat) {
      const { phase, bid, draft, hand, rules } = state;
      const give = canGive(state, seat) ? [{ id: 'schenken', label: { de: 'Spiel schenken', en: 'Concede the game' }, tone: 'muted', quiet: true }] : [];
      if (canKontra(state, seat)) give.push({ id: 'kontra', label: { de: 'Kontra', en: 'Double' }, tone: 'red', quiet: true });
      if (seat !== state.turn || phase === 'end' || state.trick.length === 3) return give;

      if (phase === 'reizen') {
        const pass = { id: 'pass', label: T.pass, tone: 'muted' };
        const own = hint(state.hands[seat], seat === forehand(state), rules);
        const tone = (value) => (own && own.good && value <= own.limit ? 'gold' : 'blue');   // Gold nur, wenn das Blatt es hergibt
        if (tone(bid.ask === 'hold' ? bid.value : nextBid(state) ?? 999) !== 'gold') pass.tone = 'gold';
        if (bid.ask === 'hold') return [{ id: `hold:${bid.value}`, label: { de: `Ja, ${bid.value} halte ich`, en: `Yes, I hold ${bid.value}` }, tone: tone(bid.value) }, pass];
        const next = nextBid(state);
        if (next === null) return [pass];
        const out = [{ id: `bid:${next}`, label: { de: `${next} sagen`, en: `Bid ${next}` }, tone: tone(next) }];
        // Abkürzung, sobald sich zwei hochschaukeln. Hohe Grands bleiben außen vor: So weit springt niemand freiwillig.
        const h = bid.stage < 3 && bid.value ? own : null;
        if (h && h.good && h.limit > next && h.limit <= 48) out.push({ id: `bid:${h.limit}`, label: { de: `Gleich ${h.limit}, dein Limit`, en: `Jump to ${h.limit}, your limit` }, tone: 'blue' });
        out.push(pass);
        return out;
      }

      if (phase === 'skat') {
        return [
          { id: 'skat', label: { de: 'Skat aufnehmen', en: 'Pick up the skat' }, tone: 'gold' },
          { id: 'handspiel', label: { de: 'Hand spielen', en: 'Play Hand' }, tone: 'blue' },
        ];
      }

      if (phase === 'druecken' || phase === 'abgeben') {
        const push = phase === 'abgeben';
        const stay = push && !rules.jacksToo;                    // Beim Schieben bleiben die Buben auf der Hand
        const out = sortHand(state.hands[seat], null, push && lowTen(state) ? LOW_TEN : ORDER).filter((card) => !stay || rank(card) !== 'J').map((card) => ({ id: `wahl:${card}`, card, selected: state.pick.includes(card) }));
        if (state.pick.length === 2) {
          out.push(!push ? { id: 'druecken', label: { de: 'Diese beiden drücken', en: 'Discard these two' }, tone: 'gold' }
            : { id: 'weitergeben', label: state.asked === 2 ? { de: 'Weglegen', en: 'Put away' } : { de: 'Weitergeben', en: 'Pass on' }, tone: 'gold' });
        }
        return out;
      }

      if (phase === 'grandhand') {
        return [
          { id: 'mitspielen', label: { de: 'Ramsch spielen', en: 'Play Ramsch' }, tone: 'gold' },
          { id: 'grandhand', label: { de: 'Grand Hand', en: 'Grand Hand' }, icon: 'G' },
        ];
      }
      if (phase === 'schieben') {
        return [
          { id: 'aufnehmen', label: { de: 'Skat aufnehmen', en: 'Pick up the skat' }, tone: 'gold' },
          { id: 'schieben', label: { de: 'Schieben und verdoppeln', en: 'Pass on and double' }, tone: 'red' },
        ];
      }

      if (phase === 'ansage') {
        const games = state.instead ? [] : ['C', 'S', 'H', 'D', 'G'];      // Statt Ramsch gibt es nur den Grand Hand
        if (!state.instead && nullPossible(state)) games.push('N');
        const out = games.map((g) => ({
          id: `spiel:${g}`, icon: g, group: T.chooseGame, selected: draft.game === g,
          label: g === 'N' && nullNeedsRevolution(state) ? { de: 'Revolution', en: 'Revolution' } : g === 'N' && nullNeedsOpen(state) ? { de: 'Null ouvert', en: 'Null Ouvert' } : NAME[g],
        }));
        if (draft.game === 'N' && !nullNeedsOpen(state)) out.push({ id: 'zusatz:ouvert', label: T.ouvert, group: T.extra, selected: draft.ouvert });
        if (draft.game === 'N' && canRevolt(state) && !nullNeedsRevolution(state)) out.push({ id: 'zusatz:revolution', label: { de: 'Revolution (92)', en: 'Revolution (92)' }, group: T.extra, selected: !!draft.revolution });
        if (draft.game && draft.game !== 'N' && hand) {
          out.push({ id: 'zusatz:schneider', label: { de: 'Schneider', en: 'Schneider' }, group: T.extra, selected: draft.schneider });
          out.push({ id: 'zusatz:schwarz', label: { de: 'Schwarz', en: 'Schwarz' }, group: T.extra, selected: draft.schwarz });
          if (!rules.oldOpen || draft.game === 'G') out.push({ id: 'zusatz:ouvert', label: T.ouvert, group: T.extra, selected: draft.ouvert });
        }
        if (canSpitze(state, draft.game)) out.push({ id: 'zusatz:spitze', label: { de: 'Spitze', en: 'Spitze' }, group: T.extra, selected: !!draft.spitze });
        if (draft.game) {
          const n = gameName(draft.game, hand, draft);
          out.push({ id: 'ansagen', label: { de: `${n.de} spielen`, en: `Play ${n.en}` }, tone: 'gold' });
        }
        if (!state.instead) out.push({ id: 'zurueck', label: hand ? { de: 'Doch den Skat aufnehmen', en: 'Pick up the skat after all' } : { de: 'Anders drücken', en: 'Change the discard' }, tone: 'muted' });
        return out;
      }

      if (phase === 'kontra') {
        return [
          { id: 'kontra', label: { de: 'Kontra', en: 'Double' }, tone: 'red' },
          { id: 'weiter', label: { de: 'Ohne Kontra weiter', en: 'No double' }, tone: 'muted' },
        ];
      }
      if (phase === 're') {
        return [
          { id: 're', label: { de: 'Re', en: 'Redouble' }, tone: 'red' },
          { id: 'weiter', label: { de: 'Ohne Re weiter', en: 'No redouble' }, tone: 'muted' },
        ];
      }
      if (phase === 'bock') {
        return [
          { id: 'bock', label: { de: 'Bock, mal 8', en: 'Bock, times 8' }, tone: 'red' },
          { id: 'weiter', label: { de: 'Ohne Bock weiter', en: 'No Bock' }, tone: 'muted' },
        ];
      }
      if (phase === 'hirsch') {
        return [
          { id: 'hirsch', label: { de: 'Hirsch, mal 16', en: 'Hirsch, times 16' }, tone: 'red' },
          { id: 'weiter', label: { de: 'Ohne Hirsch weiter', en: 'No Hirsch' }, tone: 'muted' },
        ];
      }

      if (phase === 'tausch') {
        const { pick: own, n } = state.swap;
        const out = [];
        if (n < SWAPS) {
          for (const card of sortHand(state.hands[seat], 'N')) out.push({ id: `eigene:${card}`, card, selected: own === card });
          if (own) for (const card of sortHand(state.hands[mateOf(state, seat)], 'N')) out.push({ id: `tausch:${card}`, card });
        }
        out.push({ id: 'fertig', label: { de: 'Fertig', en: 'Done' }, tone: 'gold', quiet: true });
        return out;
      }

      if (phase === 'schenken') {
        return [
          { id: 'zustimmen', label: { de: 'Ja, schenken', en: 'Yes, concede' }, tone: 'gold' },
          { id: 'weiterspielen', label: { de: 'Weiterspielen', en: 'Play on' }, tone: 'muted' },
        ];
      }
      if (phase === 'geschenk') {
        return [
          { id: 'annehmen', label: { de: 'Annehmen', en: 'Accept' }, tone: 'gold' },
          { id: 'ablehnen', label: { de: 'Nein, Schneider', en: 'No, Schneider' }, tone: 'red' },
        ];
      }
      return playable(state, seat).map((card) => ({ id: `play:${card}`, card })).concat(give);
    },

    apply(state, seat, actionId, ctx) {
      const cut = actionId.indexOf(':');
      const verb = cut < 0 ? actionId : actionId.slice(0, cut);
      const arg = cut < 0 ? '' : actionId.slice(cut + 1);
      const { bid, draft } = state;

      switch (verb) {
        /* --- Reizen --- */
        case 'bid':
          bid.value = Number(arg);
          bid.top[seat] = bid.value;
          bid.said[seat] = { what: 'bid', value: bid.value };
          ctx.emit({ type: 'say', sound: 'bid', seat, text: arg });
          if (bid.stage === 3) winBid(state, seat);
          else { bid.ask = 'hold'; state.turn = bid.listener; }
          return;
        case 'hold':
          bid.top[seat] = bid.value;
          bid.said[seat] = { what: 'hold', value: bid.value };
          ctx.emit({ type: 'say', sound: 'bid', seat, text: { de: 'Ja', en: 'Yes' } });
          bid.ask = 'say';
          state.turn = bid.speaker;
          return;
        case 'pass':
          if ((bid.ask === 'hold' ? bid.value : nextBid(state)) === 18) bid.shy[seat] = true;
          bid.said[seat] = { what: 'pass' };
          ctx.emit({ type: 'say', sound: 'pass', seat, text: T.pass });
          afterPass(state, seat === bid.speaker ? bid.listener : bid.speaker, ctx);
          return;

        /* --- Skat, Drücken, Ansage --- */
        case 'skat':
          state.fresh = state.skat;
          state.hands[seat] = state.hands[seat].concat(state.skat);
          state.skat = [];
          state.phase = 'druecken';
          ctx.emit({ type: 'flip' });
          return;
        case 'handspiel':
          state.hand = true;
          state.phase = 'ansage';
          return;
        case 'wahl':
          if (state.pick.includes(arg)) state.pick = state.pick.filter((c) => c !== arg);
          else state.pick = state.pick.slice(-1).concat(arg);
          return;
        case 'druecken':
          state.skat = state.pick;
          state.hands[seat] = state.hands[seat].filter((c) => !state.pick.includes(c));
          state.pick = [];
          state.phase = 'ansage';
          return;

        /* --- Ramsch: Grand Hand statt Ramsch, Schieben --- */
        case 'mitspielen':
          if (!askNext(state)) startPush(state, ctx);
          return;
        case 'grandhand':
          Object.assign(state, { declarer: seat, hand: true, instead: true, game: null, phase: 'ansage', draft: { ...noDraft(), game: 'G' } });
          return;
        case 'aufnehmen':
          state.fresh = state.skat;
          state.hands[seat] = state.hands[seat].concat(state.skat);
          state.skat = [];
          state.phase = 'abgeben';
          ctx.emit({ type: 'say', sound: 'take', seat, text: { de: 'Ich nehme auf', en: 'I pick up' } });
          return;
        case 'schieben':
          state.push.blind.push(seat);
          ctx.emit({ type: 'say', sound: 'slide', seat, text: { de: 'Ungesehen weiter!', en: 'Passed on unseen!' } });
          pushNext(state, ctx);
          return;
        case 'weitergeben':
          state.skat = state.pick;
          state.hands[seat] = state.hands[seat].filter((c) => !state.pick.includes(c));
          state.push.took.push(seat);
          state.push.laid[seat] = state.pick;
          state.pick = [];
          state.fresh = [];
          pushNext(state, ctx);
          return;

        case 'zurueck':
          state.draft = noDraft();
          if (state.hand) { state.hand = false; state.phase = 'skat'; return; }
          state.pick = state.skat;
          state.hands[seat] = state.hands[seat].concat(state.skat);
          state.skat = [];
          state.phase = 'druecken';
          return;
        case 'spiel':
          state.draft = { ...noDraft(), game: arg, ouvert: arg === 'N' && nullNeedsOpen(state) };
          if (arg === 'N' && nullNeedsRevolution(state)) state.draft.revolution = true;
          return;
        case 'zusatz':
          draft[arg] = !draft[arg];
          if (draft.game === 'N') {
            // Revolution heißt immer auch ouvert.
            if (arg === 'revolution' && draft.revolution) draft.ouvert = true;
            if (arg === 'ouvert' && !draft.ouvert) draft.revolution = false;
            if (arg === 'revolution' && !draft.revolution) draft.ouvert = nullNeedsOpen(state);
            return;
          }
          if (arg === 'spitze') return;
          // Schwarz schließt Schneider ein, Ouvert schließt beides ein.
          if (draft[arg]) { if (arg !== 'schneider') draft.schneider = true; if (arg === 'ouvert') draft.schwarz = true; }
          else { if (arg !== 'ouvert') draft.ouvert = false; if (arg === 'schneider') draft.schwarz = false; }
          return;
        case 'ansagen': {
          state.game = draft.game;
          state.ann = { schneider: draft.schneider, schwarz: draft.schwarz, ouvert: draft.ouvert };
          for (const extra of ['spitze', 'revolution']) if (draft[extra]) state.ann[extra] = true;
          state.draft = noDraft();
          state.fresh = [];
          ctx.emit({ type: 'say', sound: 'announce', seat, text: gameName(state.game, state.hand, state.ann) });
          state.asked = 0;
          askKontra(state, ctx);
          return;
        }

        /* --- Kontra und Re --- */
        case 'kontra':
          if (state.phase === 'play') state.back = state.turn;
          state.kontra = 2;
          state.kontraBy = seat;
          state.phase = 're';
          state.turn = state.declarer;
          ctx.emit({ type: 'say', sound: 'double', seat, text: { de: 'Kontra!', en: 'Double!' } });
          return;
        case 're':
          state.kontra = 4;
          ctx.emit({ type: 'say', sound: 'redouble', seat, text: { de: 'Re!', en: 'Redouble!' } });
          if (state.rules.hirsch) { state.phase = 'bock'; state.turn = state.kontraBy; } else startPlay(state, ctx);
          return;
        case 'bock':
          state.kontra = 8;
          state.phase = 'hirsch';
          state.turn = state.declarer;
          ctx.emit({ type: 'say', sound: 'redouble', seat, text: { de: 'Bock!', en: 'Bock!' } });
          return;
        case 'hirsch':
          state.kontra = 16;
          ctx.emit({ type: 'say', sound: 'redouble', seat, text: { de: 'Hirsch!', en: 'Hirsch!' } });
          startPlay(state, ctx);
          return;
        case 'weiter':
          if (state.phase === 'kontra') { state.asked += 1; askKontra(state, ctx); } else startPlay(state, ctx);
          return;

        /* --- Revolution: Die Gegenspieler tauschen untereinander --- */
        case 'eigene':
          state.swap.pick = state.swap.pick === arg ? null : arg;
          return;
        case 'tausch': {
          const mate = mateOf(state, seat);
          const own = state.swap.pick;
          state.hands[seat] = state.hands[seat].map((c) => (c === own ? arg : c));
          state.hands[mate] = state.hands[mate].map((c) => (c === arg ? own : c));
          state.swap.pick = null;
          state.swap.n += 1;
          return;
        }
        case 'fertig':
          ctx.emit({ type: 'say', sound: 'swap', seat, text: { de: 'So passt es', en: 'That will do' } });
          if (state.swap.asked === 0) { state.swap = { asked: 1, pick: null, n: 0 }; state.turn = mateOf(state, seat); return; }
          state.swap = { asked: 2, pick: null, n: 0 };
          startPlay(state, ctx);
          return;

        /* --- Schenken --- */
        case 'schenken':
          state.gift.used.push(seat);
          state.gift.back = state.turn;
          state.phase = 'schenken';
          state.turn = mateOf(state, seat);
          ctx.emit({ type: 'say', sound: 'pass', seat, text: { de: 'Schenken wir?', en: 'Shall we concede?' } });
          return;
        case 'weiterspielen':
          state.phase = 'play';
          state.turn = state.gift.back;
          ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: 'Nein, weiter!', en: 'No, play on!' } });
          return;
        case 'zustimmen':
          ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: 'Geschenkt!', en: 'We concede!' } });
          // Beim Null und bei angesagtem Schneider gibt es nichts mehr zu holen, da wird nicht gefragt.
          if (state.game === 'N' || state.ann.schneider) { giveGame(state, ctx); return; }
          state.phase = 'geschenk';
          state.turn = state.declarer;
          return;
        case 'annehmen':
          ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: 'Danke!', en: 'Thank you!' } });
          giveGame(state, ctx);
          return;
        case 'ablehnen':
          state.gift.must = true;
          state.phase = 'play';
          state.turn = state.gift.back;
          ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: 'Nein, Schneider!', en: 'No, Schneider!' } });
          return;

        /* --- Stiche --- */
        case 'play': {
          if (state.trick.length) {
            const lead = group(state.trick[0].card, state.game);
            if (group(arg, state.game) !== lead && !state.voids[seat].includes(lead)) state.voids[seat].push(lead);
          }
          state.hands[seat] = state.hands[seat].filter((c) => c !== arg);
          state.played[seat].push(arg);
          state.trick.push({ seat, card: arg });
          state.turn = (seat + 1) % 3;
          return;
        }
        case 'collect': {
          const cards = state.trick.map((x) => x.card);
          const winner = state.trick[kit.trickWinner(cards, strength(state))].seat;
          let gain = sum(cards, eyes);
          state.last = { winner, cards: state.trick };
          state.trick = [];
          state.tricks[winner] += 1;
          state.turn = winner;
          const count = sum(state.tricks);
          if (state.game === 'R' && count === 10 && (state.rules.skatTo || 'letzter') === 'letzter') {
            gain += skatEyes(state);
            ctx.emit({ type: 'bonus', seat: winner, text: { de: 'Der Skat kommt dazu', en: 'Plus the skat' }, value: skatEyes(state) });
          }
          state.eyes[winner] += gain;
          ctx.emit({ type: 'trick', seat: winner, value: state.game === 'N' ? 0 : gain });     // beim Null zählen keine Augen
          if (state.declarer !== null && state.game !== 'N') {
            const solo = winner === state.declarer;
            const now = solo ? state.eyes[winner] : sum(defenders(state), (s) => state.eyes[s]);
            const crossed = (n) => now >= n && now - gain < n;
            if (crossed(90)) ctx.emit({ type: 'bonus', sound: 'announce', seat: winner, text: { de: 'Schneider!', en: 'Schneider!' }, value: 1 });
            else if (!solo && crossed(60)) ctx.emit({ type: 'bonus', seat: winner, text: { de: 'Spiel gekippt', en: 'Contract broken' }, value: now });
          }
          if (count === 10 && state.ann.spitze) {
            const made = spitzeMade(state);
            ctx.emit({ type: 'bonus', sound: made ? 'announce' : 'bust', seat: state.declarer, text: made ? { de: 'Spitze!', en: 'Spitze!' } : { de: 'Spitze verfehlt', en: 'Spitze missed' }, ...(made ? { value: 1 } : {}) });
          }
          if (count === 10 || (state.game === 'N' && winner === state.declarer)) { state.phase = 'end'; ctx.emit({ type: 'flip' }); }
        }
      }
    },

    /** Falsche Karte bei der Spielhilfe „Foul“. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'end'; } },

    result(state) {
      if (state.phase !== 'end') return null;
      const { declarer, game, bid } = state;
      const { bierlachs } = state.rules;
      const foul = state.foul ?? null;
      const wrong = (s) => ({ de: `{s${s}}: falsche Karte gespielt`, en: `{s${s}}: played a wrong card` });
      const points = [0, 0, 0];
      const twice = stake(state);
      const bockLine = { label: { de: 'Bockrunde', en: 'Bock round' }, value: '× 2' };

      if (game === null) {
        return closing(state, {
          points, winners: [],
          title: { de: 'Eingepasst, niemand wollte spielen', en: 'Passed in, nobody wanted to play' },
          lines: [{ label: { de: 'Alle drei haben gepasst', en: 'All three passed' }, value: '0' }],
          total: '0',
        });
      }

      if (game === 'R') {
        const pushed = pushFactor(state);
        const doubled = [];
        if (pushed > 1) doubled.push({ label: [{ de: 'Einmal ungesehen geschoben', en: 'Passed on unseen once' }, { de: 'Zweimal ungesehen geschoben', en: 'Passed on unseen twice' }, { de: 'Dreimal ungesehen geschoben', en: 'Passed on unseen three times' }][state.push.blind.length - 1], value: `× ${pushed}` });
        if (twice > 1) doubled.push(bockLine);
        const { skatTo, sweep, plainVirgin } = state.rules;
        const all = sum(state.eyes);
        const swept = foul !== null || sweep === 'aus' ? -1 : sweep === 'augen' ? state.eyes.findIndex((e) => e === all) : state.tricks.indexOf(10);
        if (swept >= 0) {
          const worth = 120 * pushed;
          // Im Bierlachs gibt es kein Plus, dafür schreiben die beiden anderen an.
          if (bierlachs) { for (const s of [0, 1, 2]) if (s !== swept) points[s] = -worth; } else points[swept] = worth;
          const lines = [{ label: { de: 'Durchmarsch', en: 'Clean sweep' }, value: '120' }, ...doubled];
          if (bierlachs) lines.push({ label: { de: 'Bierlachs: Minus für jeden der anderen', en: 'Bierlachs: minus for each of the others' }, value: `−${worth * twice}` });
          return closing(state, {
            points, winners: [swept],
            title: state.tricks[swept] === 10 ? { de: 'Durchmarsch! Alle Stiche im Ramsch', en: 'Clean sweep! Every trick in Ramsch' } : { de: 'Durchmarsch! Alle Augen im Ramsch', en: 'Clean sweep! Every card point in Ramsch' },
            lines, ...(bierlachs ? {} : { total: String(worth * twice) }),
          });
        }
        const top = Math.max(...state.eyes);
        const extra = foul === null && skatTo === 'verlierer' ? skatEyes(state) : 0;
        const most = foul === null ? top + extra : 120;
        const virgin = foul === null && !plainVirgin && state.tricks.includes(0) ? 2 : 1;
        const losers = [0, 1, 2].filter((s) => (foul === null ? state.eyes[s] === top : s === foul));
        const lost = most * virgin * pushed;
        for (const s of losers) points[s] = -lost;
        const lines = [foul === null ? { label: { de: 'Meiste Augen', en: 'Most card points' }, value: String(top) } : { label: wrong(foul), value: String(most) }];
        if (extra) lines.push({ label: { de: 'Der Skat kommt zum Verlierer', en: 'The skat goes to the loser' }, value: `+ ${extra}` });
        if (virgin > 1) lines.push({ label: { de: 'Jungfrau: jemand blieb ohne Stich', en: 'Virgin: someone took no trick' }, value: '× 2' });
        lines.push(...doubled, { label: { de: 'Im Ramsch sind das Minuspunkte', en: 'In Ramsch these count against you' }, value: `−${lost * twice}` });
        return closing(state, {
          points, winners: [0, 1, 2].filter((s) => !losers.includes(s)),
          title: foul !== null ? { de: `Foul: {s${foul}}`, en: `Foul: {s${foul}}` } : losers.length === 1 ? { de: `Ramsch verloren hat {s${losers[0]}} mit ${most} Augen`, en: `Ramsch lost by {s${losers[0]}} with ${most} card points` } : losers.length > 1 ? { de: `Ramsch verloren mit je ${most} Augen`, en: `Ramsch lost with ${most} card points each` } : { de: `Ramsch verloren mit ${most} Augen`, en: `Ramsch lost with ${most} card points` },
          lines, total: String(-lost * twice),
        });
      }

      const r = settle(state);
      const name = gameName(game, state.hand, state.ann);
      const others = defenders(state);
      const lines = [];
      const notes = [];
      if (game === 'N') lines.push({ label: { de: `Fester Wert ${name.de}`, en: `Fixed value ${name.en}` }, value: String(r.value) });
      else {
        lines.push({ label: { de: `Grundwert ${NAME[game].de}`, en: `Base value ${NAME[game].en}` }, value: String(r.base) });
        r.steps.forEach(([label, n], i) => lines.push({ label, value: i ? `+ ${n}` : String(n) }));
        const raw = factor(r.steps);
        lines.push({ label: { de: `${r.base} mal ${raw}`, en: `${r.base} times ${raw}` }, value: `= ${r.base * raw}` });
        if (r.overbid) lines.push({ label: { de: `Überreizt: gereizt ${bid.value}, also ${r.base} mal ${r.factor}`, en: `Overbid: bid ${bid.value}, so ${r.base} times ${r.factor}` }, value: `= ${r.value}` });
      }
      if (state.kontra > 1) lines.push({ label: KONTRA[state.kontra], value: `× ${state.kontra}` });
      if (!r.won) lines.push(r.lose === -2 ? { label: { de: 'Verloren zählt doppelt', en: 'Lost games count double' }, value: '× −2' } : { label: { de: 'Verlorenes Handspiel zählt einfach', en: 'A lost Hand game counts single' }, value: '× −1' });
      points[declarer] = r.points;
      if (state.seeger) {
        points[declarer] += r.won ? 50 : -50;
        lines.push(r.won
          ? { label: { de: 'Seeger-Fabian: Spiel gewonnen', en: 'Seeger-Fabian: game won' }, value: '+ 50' }
          : { label: { de: 'Seeger-Fabian: Spiel verloren', en: 'Seeger-Fabian: game lost' }, value: '− 50' });
        if (!r.won) {
          for (const s of others) points[s] = 40;
          notes.push({ de: `Jeder Gegenspieler bekommt ${40 * twice} Punkte.`, en: `Each defender gets ${40 * twice} points.` });
        }
      }
      if (twice > 1) lines.push(bockLine);
      // Bierlachs kennt nur Minus: Ein gewonnenes Spiel schreiben die beiden Gegenspieler an.
      const credit = bierlachs > 0 && r.won;
      if (credit) {
        points[declarer] = 0;
        for (const s of others) points[s] = -r.points;
        lines.push({ label: { de: 'Bierlachs: Minus für jeden Gegenspieler', en: 'Bierlachs: minus for each defender' }, value: `−${r.points * twice}` });
      }
      if (foul !== null) lines.unshift({ label: wrong(foul), value: { de: 'Foul', en: 'Foul' } });
      else if (r.given) notes.push({ de: 'Geschenkt: Die Gegenspieler haben aufgegeben. Das zählt als einfach gewonnen.', en: 'Conceded: the defenders gave up. That counts as a simple win.' });
      else if (r.refused) notes.push({ de: 'Wer das Geschenk ablehnt, braucht 90 Augen.', en: 'Whoever refuses the concession needs 90 card points.' });
      let title;
      const own = r.own;
      if (foul !== null) title = { de: `${name.de} ${r.won ? 'gewonnen' : 'verloren'} durch Foul`, en: `${name.en} ${r.won ? 'won' : 'lost'} by a foul` };
      else if (r.given && r.won) title = { de: `${name.de} gewonnen, geschenkt`, en: `${name.en} won, conceded` };
      else if (game === 'N') title = r.won ? { de: `${name.de} gewonnen, kein Stich`, en: `${name.en} won, not a single trick` } : { de: `${name.de} verloren, ein Stich ging an den Alleinspieler`, en: `${name.en} lost, the declarer took a trick` };
      else if (r.overbid) title = { de: `${name.de} überreizt, ${own} zu ${120 - own} Augen`, en: `${name.en} overbid, ${own} to ${120 - own}` };
      else if (r.noSpitze && own >= 61) title = { de: `${name.de} verloren, die Spitze hat gefehlt`, en: `${name.en} lost, the Spitze was missed` };
      else if (r.refused && own >= 61) title = { de: `${name.de} verloren, Schneider verfehlt mit ${own} Augen`, en: `${name.en} lost, Schneider missed with ${own}` };
      else if (r.missed && own >= 61) title = { de: `${name.de} verloren, Ansage verfehlt mit ${own} Augen`, en: `${name.en} lost, announcement missed with ${own}` };
      else {
        const all = state.tricks[declarer] === 10 || state.tricks[declarer] === 0;
        const extra = all ? ', Schwarz' : own >= 90 || own <= 30 ? ', Schneider' : '';
        title = { de: `${name.de} ${r.won ? 'gewonnen' : 'verloren'}${extra}, ${own} zu ${120 - own} Augen`, en: `${name.en} ${r.won ? 'won' : 'lost'}${extra}, ${own} to ${120 - own}` };
      }
      const lead = (t) => ({ de: `{s${declarer}}: ${t.de}`, en: `{s${declarer}}: ${t.en}` });
      return closing(state, {
        points, winners: r.won ? [declarer] : others, title: lead(title), lines, notes,
        ...(credit ? {} : { total: String(points[declarer] * twice), totalSeat: declarer }),
      }, r);
    },

    view(state, seat) {
      const { phase, declarer, game, bid, draft } = state;
      const myTurn = seat >= 0 && phase !== 'end' && seat === state.turn && state.trick.length < 3;
      const solo = declarer !== null && seat === declarer;
      const over = phase === 'end';
      const swapping = phase === 'tausch' && seat >= 0 && !solo;     // Revolution: Beide Gegenspieler sehen alles außer dem Skat

      /* Zonen */
      const zones = [];
      for (const s of [0, 1, 2]) {
        const cards = state.hands[s];
        const shared = !!state.swap && seat >= 0 && !solo && s !== declarer;
        const visible = s === seat || over || (s === declarer && isOpen(state)) || (shared && !swapping);
        const kind = game || (s === seat && solo ? draft.game : null);
        zones.push({
          id: `hand${s}`, kind: 'hand', owner: s,
          cards: visible ? sortHand(cards, kind, lowTen(state) ? LOW_TEN : ORDER).map((c) => show(c, s === seat && s === state.turn && (phase === 'druecken' || phase === 'abgeben') && state.fresh.includes(c) ? { mark: '+' } : undefined)) : hide(cards.length, `h${s}-`),
        });
      }
      if (swapping) {
        // In zwei Hälften, damit die Karten auch im Querformat neben die offenen des Alleinspielers passen
        const m = mateOf(state, seat);
        const cards = sortHand(state.hands[m], 'N').map((c) => show(c));
        const name = { de: `Karten von {s${m}}`, en: `Cards of {s${m}}` };
        zones.push({ id: 'partner', kind: 'row', label: name, cards: cards.slice(0, 5) }, { id: 'partner2', kind: 'row', cards: cards.slice(5) });
      }
      zones.push({ id: 'trick', kind: 'trick', cards: state.trick.map((x) => show(x.card, { by: x.seat })) });
      if (over && state.skat.length) zones.push({ id: 'skat', kind: 'row', label: { de: 'Skat', en: 'Skat' }, cards: state.skat.map((c) => show(c)) });
      else if (state.skat.length && !swapping) {   // Beim Tausch der Revolution braucht das Blatt des Partners den Platz
        const laid = declarer !== null && !state.hand && phase !== 'skat';
        zones.push({ id: 'skat', kind: 'stack', label: laid ? { de: 'Gedrückt', en: 'Discard' } : { de: 'Skat', en: 'Skat' }, count: 2, cards: hide(1, 'skat') });
      }

      /* Spielwert */
      let score = null;
      const label = (g) => ({ de: `Grundwert ${NAME[g].de}`, en: `Base ${NAME[g].en}` });
      const grades = (exact) => (exact ? { de: 'Gewinnstufen', en: 'Multiplier' } : { de: 'Stufen, mindestens', en: 'Multiplier, at least' });
      const fixed = (v) => ({ left: v.value, right: state.kontra, op: '×', total: v.value * state.kontra, leftLabel: { de: 'Fester Wert Null', en: 'Fixed value Null' }, rightLabel: state.kontra > 1 ? { de: 'Kontra', en: 'Doubled' } : { de: 'Einfach', en: 'Single' } });
      if (phase === 'ansage' && solo && draft.game) {
        const v = draftValue(state, draft);
        score = draft.game === 'N' ? fixed(v) : { left: v.base, right: v.factor, op: '×', total: v.value, leftLabel: label(draft.game), rightLabel: grades(!state.hand) };
      } else if (game === 'N') score = fixed({ value: nullValue(state.rules, state.hand, state.ann) });
      else if (game && game !== 'R') {
        let f;
        let exact = over;
        if (over) f = settle(state).factor;
        else {
          const run = matadors(game, ownerSeenBy(state, seat));
          const mine = state.eyes[declarer] + (solo && !state.hand ? skatEyes(state) : 0);
          const theirs = sum(defenders(state), (s) => state.eyes[s]);
          f = factor(levels(run, { hand: state.hand, ann: state.ann, oldOpen: state.rules.oldOpen && game === 'G', schneider: mine >= 90 || theirs >= 90, schwarz: false }));
          exact = run.exact;
        }
        const base = baseOf(state.rules, game, state.ann.ouvert);
        score = { left: base, right: f * state.kontra, op: '×', total: base * f * state.kontra, leftLabel: label(game), rightLabel: state.kontra > 1 ? { de: `Stufen mal ${state.kontra} (Kontra)`, en: `Multiplier times ${state.kontra} (doubled)` } : grades(exact) };
      }

      /* Fakten und Augen */
      const facts = [];
      const series = state.queue[0];
      if (series) {
        const no = series.size - series.left + 1;
        const twice = series.kind === 'bock' ? ' (× 2)' : '';
        facts.push({ label: series.kind === 'bock' ? { de: 'Bockrunde', en: 'Bock round' } : { de: 'Ramschrunde', en: 'Ramsch round' }, value: { de: `${no} von ${series.size}${twice}`, en: `${no} of ${series.size}${twice}` } });
      }
      if (game) facts.push({ label: { de: 'Spiel', en: 'Game' }, value: gameName(game, state.hand, state.ann), ...(game === 'R' ? {} : { icon: game }) });
      if (bid.value) facts.push({ label: phase === 'reizen' ? { de: 'Gereizt bis', en: 'Bidding at' } : { de: 'Reizwert', en: 'Bid' }, value: String(bid.value) });
      if (state.rules.pott && state.pot) facts.push({ label: { de: 'Pott', en: 'Pot' }, value: { de: `${state.pot} Punkte`, en: `${state.pot} points` } });
      if (state.push.blind.length) facts.push({ label: { de: 'Geschoben', en: 'Passed unseen' }, value: `× ${pushFactor(state)}` });
      if (declarer !== null) facts.push({ label: { de: 'Alleinspieler', en: 'Declarer' }, seat: declarer });
      if (solo && !state.hand && game && game !== 'N' && !over) facts.push({ label: { de: 'Gedrückt', en: 'Discarded' }, value: { de: `${skatEyes(state)} Augen`, en: `${skatEyes(state)} points` } });
      let meters = null;
      if (game === 'R') meters = phase !== 'play' && !over ? [] : [0, 1, 2].map((s) => ({ label: { de: 'Augen', en: 'Card points' }, value: state.eyes[s], max: 120, seat: s }));
      else if (game && game !== 'N') {
        const both = sum(defenders(state), (s) => state.eyes[s]);
        const goal = state.ann.schneider || state.gift.must ? 90 : 61;
        meters = [
          { label: { de: 'Alleinspieler', en: 'Declarer' }, value: state.eyes[declarer] + (over ? skatEyes(state) : 0), max: 120, goal, seat: declarer },
          { label: solo || seat < 0 ? { de: 'Gegenspieler', en: 'Defenders' } : { de: `Du und {s${defenders(state).find((d) => d !== seat)}}`, en: `You and {s${defenders(state).find((d) => d !== seat)}}` }, value: both, max: 120, goal: 121 - goal, mine: !solo && seat >= 0 },
        ];
      }

      /* Abzeichen */
      const badges = (s) => {
        const out = [];
        if (s === declarer) out.push({ text: { de: 'Alleinspieler', en: 'Declarer' }, tone: 'gold' });
        if (phase === 'reizen') {
          out.push({ text: POSITION[position(state, s)], tone: 'muted' });
          const said = bid.said[s];
          if (said?.what === 'pass') out.push({ text: { de: 'passt', en: 'passes' }, tone: 'muted' });
          else if (said?.what === 'bid') out.push({ text: { de: `sagt ${said.value}`, en: `bids ${said.value}` }, tone: 'gold' });
          else if (said?.what === 'hold') out.push({ text: { de: `hält ${said.value}`, en: `holds ${said.value}` }, tone: 'green' });
          else if (s === bid.listener) out.push({ text: { de: 'hört', en: 'listens' }, tone: 'blue' });
        } else if (s === forehand(state) && !over && !state.last) out.push({ text: POSITION[0], tone: 'muted' });
        if (game && game !== 'R' && !solo && seat >= 0 && s !== declarer && s !== seat) out.push({ text: { de: 'Partner', en: 'Partner' }, tone: 'green' });
        if (s === state.kontraBy) out.push({ text: state.kontra >= 8 ? { de: 'Bock', en: 'Bock' } : { de: 'Kontra', en: 'Double' }, tone: 'red' });
        if (s === declarer && state.kontra >= 4) out.push({ text: state.kontra === 16 ? { de: 'Hirsch', en: 'Hirsch' } : { de: 'Re', en: 'Redouble' }, tone: 'red' });
        if (s === declarer && state.gift.must) out.push({ text: { de: 'braucht 90', en: 'needs 90' }, tone: 'red' });
        if (state.push.blind.includes(s) && !state.last) out.push({ text: { de: 'schiebt blind', en: 'passed unseen' }, tone: 'red' });
        return out;
      };

      return {
        phase,
        prompt: prompt(state, seat, myTurn),
        tip: myTurn ? tip(state, seat) : null,
        seats: [0, 1, 2].map((s) => ({ cards: state.hands[s].length, tricks: state.tricks[s], points: state.eyes[s], badges: badges(s) })),
        zones, facts, score, meters: meters || [],
        ...(myTurn && phase === 'abgeben' && !state.rules.jacksToo ? { why: Object.fromEntries(state.hands[seat].filter((c) => rank(c) === 'J').map((c) => [c, { de: 'Buben dürfen nicht weitergegeben werden', en: 'Jacks must not be passed on' }])) } : {}),
        lastTrick: state.last && { winner: state.last.winner, cards: state.last.cards.map((x) => show(x.card, { by: x.seat })) },
      };
    },

    /**
     * Verteilt alles neu, was seat nicht wissen kann, und zwar gleichverteilt
     * über alle Verteilungen, die zu den bisher gezeigten Fehlfarben passen.
     */
    determinize(state, seat, rng) {
      const s = clone(state);
      const busy = s.phase === 'abgeben' ? s.turn : s.declarer;     // Wer gerade Karten auswählt, tut das verdeckt
      if (seat !== busy) { s.pick = []; s.fresh = []; s.draft = noDraft(); }
      const mine = s.push.laid[seat] || [];                         // Schieberamsch: die eigenen weitergegebenen Karten kennt nur dieser Sitz
      s.push.laid = s.push.laid.map((l, p) => (p === seat ? l : []));
      if (s.swap) {
        if (seat !== s.turn) s.swap.pick = null;
        // Nach dem Aufdecken kennen die Gegenspieler alle dreißig Karten und damit auch den Skat.
        if (seat >= 0 && seat !== s.declarer) return s;
      }
      const knowsSkat = s.declarer !== null && seat === s.declarer && !s.hand && s.phase !== 'skat';
      const secret = [0, 1, 2].filter((p) => p !== seat && !(p === s.declarer && isOpen(s)));
      const pool = secret.flatMap((p) => s.hands[p]).concat(knowsSkat ? [] : s.skat);
      const skatSize = knowsSkat ? 0 : s.skat.length;
      const [a, b] = secret;
      const sizeA = a === undefined ? 0 : s.hands[a].length;
      // Geschobene Karten: Wo können die eigenen zwei jetzt sein, und wo kein Bube? Beim Schieben ist
      // jeder nur einmal dran, also haben sie nur Spieler, die danach aufgenommen haben, oder sie liegen im Skat.
      const { took } = s.push;
      const later = mine.length ? took.slice(took.indexOf(seat) + 1).concat(s.phase === 'abgeben' ? s.turn : []) : [];
      const blocked = (p, card) => p === undefined || s.voids[p].includes(group(card, s.game)) || (mine.includes(card) && !later.includes(p));
      const notInSkat = (card) => took.length > 0 && rank(card) === 'J' && !s.rules.jacksToo;
      if (secret.length === 3) { // Zuschauer: niemandes Blatt ist bekannt
        const cards = kit.shuffle(pool, rng);
        for (const p of secret) s.hands[p] = cards.splice(0, s.hands[p].length);
        s.skat = cards;
        return s;
      }
      // Klassen: 0 = nur Skat, 1 = nur a, 2 = nur b, 3 = beide (jeweils oder Skat)
      const cls = [[], [], [], []];
      const kept = [[], [], [], []];                                // dieselben Klassen für Karten, die nicht im Skat liegen können
      for (const c of kit.shuffle(pool, rng)) (notInSkat(c) ? kept : cls)[(s.game && blocked(a, c) ? 0 : a === undefined ? 0 : 1) + (s.game && blocked(b, c) ? 0 : b === undefined ? 0 : 2)].push(c);
      const choose = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
      const cases = [];
      let total = 0;
      const left = skatSize - cls[0].length;
      for (let x = 0; x <= left; x++) {
        for (let y = 0; x + y <= left; y++) {
          const z = left - x - y;
          const needA = sizeA - (cls[1].length - x) - kept[1].length;
          const ways = choose(cls[1].length, x) * choose(cls[2].length, y) * choose(cls[3].length, z) * choose(cls[3].length - z + kept[3].length, needA);
          if (ways > 0) { total += ways; cases.push([ways, x, y, z, needA]); }
        }
      }
      let r = rng() * total;
      let pickCase = cases[cases.length - 1];
      for (const c of cases) { r -= c[0]; if (r < 0) { pickCase = c; break; } }
      const [, x, y, z, needA] = pickCase;
      const skat = cls[0].concat(cls[1].slice(0, x), cls[2].slice(0, y), cls[3].slice(0, z));
      const free = kept[3].length ? kit.shuffle(cls[3].slice(z).concat(kept[3]), rng) : cls[3].slice(z);
      if (a !== undefined) s.hands[a] = cls[1].slice(x).concat(kept[1], free.slice(0, needA));
      if (b !== undefined) s.hands[b] = cls[2].slice(y).concat(kept[2], free.slice(needA));
      if (!knowsSkat) s.skat = skat;
      return s;
    },
  };

  /* ---------------------------------------------------------------- */
  /* Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt */
  /* ---------------------------------------------------------------- */
  /** Wie weit trägt das eigene Blatt beim Reizen? */
  function reach(state, seat, need) {
    const h = hint(state.hands[seat], seat === forehand(state), state.rules);
    let de = 'Dein Blatt ist schwach, Passen ist vernünftig.';
    let en = 'Your hand is weak, passing is sensible.';
    if (h) {
      const word = need > h.limit ? { de: 'nur bis', en: 'only good' } : h.good ? { de: 'bis', en: 'good' } : { de: 'knapp bis', en: 'barely good' };
      const n = NAME[h.game];
      const how = h.run ? { de: ` ${h.run.with ? 'mit' : 'ohne'} ${h.run.n}, Spiel ${h.run.n + 1}`, en: ` ${h.run.with ? 'with' : 'without'} ${h.run.n}, game ${h.run.n + 1}` } : { de: '', en: '' };
      de = `Dein Blatt reicht ${word.de} ${h.limit}: ${n.de}${how.de}.`;
      en = `Your hand is ${word.en} up to ${h.limit}: ${n.en}${how.en}.`;
    }
    return { de, en };
  }

  /** „die Herz-Sieben“, „den Karo-Buben“ */
  const lowName = (game) => (game === 'G' ? { de: 'den Karo-Buben', en: 'jack of diamonds' } : { de: `die ${SUIT_NAMES[game].de}-Sieben`, en: `seven of ${SUIT_NAMES[game].en.toLowerCase()}` });

  function tip(state, seat) {
    const { phase, bid, draft, declarer, game } = state;
    if (phase === 'reizen') {
      const r = reach(state, seat, bid.ask === 'hold' ? bid.value : nextBid(state) ?? 999);
      if (bid.ask === 'hold') return { de: `${r.de} Mit Ja bleibst du im Rennen um das Alleinspiel.`, en: `${r.en} Yes keeps you in the race to play alone.` };
      return { de: `${r.de} Wer am höchsten bietet, spielt allein gegen die zwei anderen.`, en: `${r.en} The highest bidder plays alone against the other two.` };
    }
    if (phase === 'skat') return { de: 'Der Skat sind die zwei Karten in der Mitte. Meist lohnt es sich, sie zu nehmen.', en: 'The skat is the two cards in the middle. Picking them up is usually worth it.' };
    if (phase === 'druecken') return { de: 'Drücken heißt weglegen. Am besten werden dabei ganze Farben leer, dann kannst du dort trumpfen.', en: 'Discard so that a whole suit runs out, then you can trump it later.' };
    if (phase === 'grandhand') return { de: 'Grand Hand heißt: allein gegen beide, nur die Buben sind Trumpf, und der Skat bleibt liegen. Lohnt sich mit Buben und Assen.', en: 'Grand Hand means alone against both, only jacks are trumps, and the skat stays down. Good with jacks and aces.' };
    if (phase === 'schieben') return { de: 'Wer aufnimmt, wird zwei schlechte Karten los. Wer ungesehen schiebt, verdoppelt, was der Verlierer bezahlt.', en: 'Picking up gets rid of two bad cards. Passing on unseen doubles what the loser pays.' };
    if (phase === 'abgeben') return state.rules.jacksToo ? { de: 'Hohe Karten bringen Augen, und Buben holen Stiche. Beides will hier niemand.', en: 'High cards bring card points and jacks win tricks. Nobody wants either here.' }
      : { de: 'Hohe Karten bringen Augen, und die will hier niemand. Buben musst du behalten.', en: 'High cards bring card points, and nobody wants those here. You have to keep jacks.' };
    if (phase === 'tausch') return state.swap.pick ? null : { de: 'Am besten sammelt einer von euch eine Farbe, die der andere gar nicht hat.', en: 'It works best if one of you collects a suit that the other does not have at all.' };
    if (phase === 'schenken') return { de: 'Schenken heißt aufgeben. Der Alleinspieler gewinnt dann einfach, ohne Schneider und Schwarz.', en: 'Conceding means giving up. The declarer then wins a simple game, without Schneider or Schwarz.' };
    if (phase === 'geschenk') return { de: 'Nimmst du an, hast du einfach gewonnen. Lehnst du ab, brauchst du 90 Augen, sonst ist das Spiel verloren.', en: 'If you accept, you have a simple win. If you refuse, you need 90 card points or the game is lost.' };
    if (phase === 'ansage' && draft.revolution) return { de: 'Sicher bist du nur mit dichten Farben wie Sieben, Neun, Bube: Unter jeder Karte fehlen dir höchstens so viele, wie du selbst hast.', en: 'You are only safe with tight suits such as seven, nine, jack: below each card you lack no more cards than you hold.' };
    if (phase === 'ansage' && draft.spitze) return { de: 'Klappt die Spitze nicht, ist das Spiel verloren. Heb die Karte also bis zum Schluss auf.', en: 'If the Spitze fails, the game is lost. So keep that card until the end.' };
    if (phase === 'ansage') return draft.game && draft.game !== 'N' ? { de: 'Oben siehst du, was dein Spiel wert ist: Grundwert mal Stufen.', en: 'At the top you see what your game is worth: base value times multiplier.' } : { de: 'Nimm die Farbe, von der du die meisten Karten hast. Buben sind immer Trumpf.', en: 'Take the suit you hold most cards of. Jacks are always trumps.' };
    if (phase === 'kontra' || phase === 're' || phase === 'bock' || phase === 'hirsch') return { de: 'Damit verdoppelt sich der Wert des Spiels, für beide Seiten.', en: 'This doubles the value of the game for both sides.' };
    if (phase !== 'play') return null;
    if (lowTen(state)) return { de: 'Ramsch: Die meisten Augen verlieren. Die Zehn steht hier zwischen Neun und Dame, wie beim Null.', en: 'Ramsch: the most card points lose. The ten ranks between nine and queen here, as in Null.' };
    if (game === 'R') return { de: 'Ramsch: Jeder spielt für sich, und die meisten Augen verlieren.', en: 'Ramsch: everyone for themselves, and the most card points lose.' };
    if (game === 'N') return seat === declarer ? { de: 'Bei Null zählt nur eins: keinen Stich bekommen. Hier ist die Zehn klein.', en: 'In Null only one thing counts: no tricks. The ten ranks low here.' } : { de: 'Ein einziger Stich für den Alleinspieler genügt euch zum Sieg.', en: 'A single trick for the declarer wins the game for you.' };
    if (state.trick.length) {
      const lead = state.trick[0].card;
      const g = group(lead, game);
      const jack = g !== 'T' && state.hands[seat].find((c) => rank(c) === 'J' && suit(c) === g);
      if (jack && !state.hands[seat].some((c) => group(c, game) === g)) return { de: `Dein ${SUIT_NAMES[g].de}-Bube zählt als Trumpf, nicht als ${SUIT_NAMES[g].de}.`, en: `Your jack of ${SUIT_NAMES[g].en.toLowerCase()} counts as a trump, not as ${SUIT_NAMES[g].en.toLowerCase()}.` };
      if (g === 'T') return { de: game === 'G' ? 'Beim Grand sind nur die vier Buben Trumpf.' : `Trumpf sind alle ${SUIT_NAMES[game].de}-Karten und die vier Buben.`, en: game === 'G' ? 'In Grand only the four jacks are trumps.' : `Trumps are all ${SUIT_NAMES[game].en.toLowerCase()} and the four jacks.` };
      return { de: 'Bedienen heißt: dieselbe Farbe legen. Die Reihenfolge ist Ass, Zehn, König, Dame, Neun.', en: 'You must follow suit. The order is ace, ten, king, queen, nine.' };
    }
    if (seat === declarer && state.ann.spitze && state.hands[seat].includes(lowTrump(game))) return { de: `Zieh alle Trümpfe und heb ${lowName(game).de} für den letzten Stich auf.`, en: `Draw all the trumps and keep the ${lowName(game).en} for the last trick.` };
    if (seat === declarer && state.eyes[seat] + (state.hand ? 0 : skatEyes(state)) > 60 && !state.ann.schneider) return { de: 'Mit über 60 Augen hast du schon gewonnen. Ab 90 zählt es als Schneider.', en: 'With more than 60 card points you have already won. From 90 it counts as Schneider.' };
    if (seat === declarer) return { de: 'Spiel hohe Trümpfe aus, damit die anderen ihre verlieren. Du brauchst 61 Augen.', en: 'Lead high trumps so the others lose theirs. You need 61 card points.' };
    return { de: 'Ihr spielt zu zweit gegen den Alleinspieler. 60 Augen reichen euch.', en: 'The two of you play against the declarer. 60 card points are enough.' };
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, card] = actionId.split(/:(.*)/);
    if (verb === 'pass') return { de: 'dein Blatt gibt nicht mehr her', en: 'your hand is not worth more' };
    if (verb === 'bid' || verb === 'hold') return { de: 'das trägt dein Blatt', en: 'your hand supports it' };
    if (verb === 'mitspielen') return { de: 'für einen Grand Hand reicht dein Blatt nicht', en: 'your hand is not good enough for Grand Hand' };
    if (verb === 'grandhand') return { de: 'mit Buben und Assen gewinnst du allein', en: 'with these jacks and aces you win alone' };
    if (verb === 'aufnehmen') return { de: 'so wirst du zwei schlechte Karten los', en: 'this gets rid of two bad cards' };
    if (verb === 'schieben') return { de: 'dein Blatt ist sicher, die anderen zahlen doppelt', en: 'your hand is safe, the others pay double' };
    if (verb === 'kontra' || verb === 'bock') return { de: 'der Alleinspieler verliert hier wahrscheinlich', en: 'the declarer will probably lose this' };
    if (verb === 're' || verb === 'hirsch') return { de: 'dein Spiel ist so gut wie sicher', en: 'your game is as good as won' };
    if (verb === 'weiter') return { de: 'Verdoppeln ist hier zu riskant', en: 'doubling is too risky here' };
    if (verb === 'eigene') return { de: 'diese Karte passt besser zu deinem Partner', en: 'this card suits your partner better' };
    if (verb === 'tausch') return { de: 'diese Karte fehlt dir', en: 'this is the card you need' };
    if (verb === 'fertig') return state.swap.n || state.swap.asked ? { de: 'so stehen eure Karten gut', en: 'your cards are well placed now' } : { de: 'Tauschen bringt hier nichts mehr', en: 'swapping does not help here' };
    if (verb === 'schenken' || verb === 'zustimmen') return { de: 'das Spiel ist verloren, so bleibt es wenigstens einfach', en: 'the game is lost, this way it stays a simple one' };
    if (verb === 'weiterspielen') return { de: 'ihr könnt das Spiel noch kippen', en: 'you can still break the contract' };
    if (verb === 'annehmen') return { de: 'ein sicherer Gewinn ist besser als ein Risiko', en: 'a sure win beats a risk' };
    if (verb === 'ablehnen') return { de: 'du holst auch 90 Augen', en: 'you will reach 90 card points too' };
    if (verb === 'zusatz') return card === 'spitze' ? { de: 'dein kleinster Trumpf bleibt sicher bis zum Schluss', en: 'your lowest trump is safe until the end' } : { de: 'das schaffst du, und es zählt mehr', en: 'you can do it, and it is worth more' };
    if (verb === 'wahl') return { de: 'diese Karte brauchst du am wenigsten', en: 'you need this card least' };
    if (verb === 'spiel') return { de: 'damit hast du die besten Aussichten', en: 'this gives you the best chances' };
    if (verb !== 'play' || state.game === 'R') return null;
    const { game, declarer, trick } = state;
    const trump = group(card, game) === 'T';
    if (!trick.length) {
      if (game === 'N') return null;
      if (trump) return seat === declarer ? { de: 'zieh den anderen die Trümpfe', en: 'draw the trumps of the others' } : { de: 'so verliert der Alleinspieler Trumpf', en: 'the declarer loses a trump this way' };
      if (rank(card) === 'A') return { de: 'das Ass ist die höchste Karte der Farbe', en: 'the ace is the highest card of its suit' };
      return { de: 'damit gibst du wenig preis', en: 'this gives little away' };
    }
    const cards = trick.map((x) => x.card).concat(card);
    const w = kit.trickWinner(cards, power(game));
    const mine = w === cards.length - 1;
    const pts = sum(cards, eyes);
    if (game === 'N') return mine ? { de: 'anders geht es nicht', en: 'there is no other way' } : { de: 'damit bleibst du unter dem Stich', en: 'this keeps you below the trick' };
    if (mine) return trick.length === 2 ? { de: `damit holst du ${pts} Augen`, en: `this wins ${pts} card points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
    const partner = seat !== declarer && trick[w].seat !== declarer;
    if (partner && eyes(card) >= 3) return { de: 'dein Partner liegt vorn, gib ihm Augen', en: 'your partner is winning, add card points' };
    return { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
  }

  /* ---------------------------------------------------------------- */
  /* Ansprache: was ist gerade zu tun?                                 */
  /* ---------------------------------------------------------------- */
  /** Schieberamsch: Was wird aus den Karten, die der Letzte weglegt? */
  const LAID_TO = {
    letzter: { de: 'zum Weglegen. Wer den letzten Stich macht, bekommt sie', en: 'to put away. Whoever takes the last trick gets them' },
    verlierer: { de: 'zum Weglegen. Der Verlierer bekommt sie am Ende dazu', en: 'to put away. The loser gets them in the end' },
    niemand: { de: 'zum Weglegen. Sie zählen für niemanden', en: 'to put away. They count for nobody' },
  };
  function prompt(state, seat, myTurn) {
    const { phase, bid, draft, declarer, game } = state;
    const who = { de: `{s${state.turn}}`, en: `{s${state.turn}}` };   // Die Oberfläche setzt den Namen ein

    if (phase === 'reizen') {
      const next = nextBid(state);
      if (!myTurn) {
        if (bid.ask === 'hold') return { de: `${who.de} überlegt, ob ${bid.value} noch geht`, en: `${who.en} considers holding ${bid.value}` };
        return next ? { de: `${who.de} überlegt: ${next} oder passen?`, en: `${who.en} considers: ${next} or pass?` } : { de: `${who.de} ist dran`, en: `${who.en} to speak` };
      }
      if (next === null && bid.ask === 'say') return { de: 'Höher geht es nicht', en: 'It does not go any higher' };
      const need = bid.ask === 'hold' ? bid.value : next;
      const ask = bid.ask === 'hold' ? { de: `Hältst du ${need}?`, en: `Do you hold ${need}?` } : { de: `Bietest du ${need}?`, en: `Do you bid ${need}?` };
      return ask;
    }

    if (phase === 'skat') return myTurn
      ? { de: `Du spielst allein, gereizt sind ${bid.value}. Nimm den Skat auf, oder spiel aus der Hand für mehr Punkte`, en: `You are the declarer at ${bid.value}. Pick up the skat, or play Hand for more points` }
      : { de: `${who.de} spielt allein und überlegt: Skat oder Hand?`, en: `${who.en} is the declarer and considers: skat or Hand?` };

    if (phase === 'druecken') {
      if (!myTurn) return { de: `${who.de} drückt zwei Karten`, en: `${who.en} discards two cards` };
      const n = state.pick.length;
      if (n < 2) return { de: `Wähle ${n ? 'noch eine Karte' : 'zwei Karten'} zum Drücken. Ihre Augen zählen am Ende für dich`, en: `Choose ${n ? 'one more card' : 'two cards'} to discard. Their points count for you in the end` };
      const e = sum(state.pick, eyes);
      return { de: `Du drückst ${e} Augen. Bestätigen oder anders wählen`, en: `You discard ${e} card points. Confirm or choose differently` };
    }

    if (phase === 'grandhand') {
      if (!myTurn) return { de: `${who.de} überlegt: Ramsch oder Grand Hand?`, en: `${who.en} considers: Ramsch or Grand Hand?` };
      return state.forced ? { de: 'Ramschrunde: mitspielen oder Grand Hand?', en: 'Ramsch round: join in or play Grand Hand?' }
        : { de: 'Alle haben gepasst: Ramsch oder Grand Hand?', en: 'Everyone passed: Ramsch or Grand Hand?' };
    }
    if (phase === 'schieben') {
      if (!myTurn) return { de: `${who.de} überlegt: aufnehmen oder ungesehen schieben?`, en: `${who.en} considers: pick up or pass on unseen?` };
      return { de: 'Skat aufnehmen oder ungesehen schieben?', en: 'Pick up the skat or pass it on unseen?' };
    }
    if (phase === 'abgeben') {
      if (!myTurn) return { de: `${who.de} sucht zwei Karten aus`, en: `${who.en} chooses two cards` };
      const n = state.pick.length;
      const where = state.asked === 2 ? LAID_TO[state.rules.skatTo] || LAID_TO.letzter : state.rules.jacksToo ? { de: `für {s${(seat + 1) % 3}}`, en: `for {s${(seat + 1) % 3}}` } : { de: `für {s${(seat + 1) % 3}}. Buben musst du behalten`, en: `for {s${(seat + 1) % 3}}. You have to keep jacks` };
      if (n < 2) return { de: `Wähle ${n ? 'noch eine Karte' : 'zwei Karten'} ${where.de}`, en: `Choose ${n ? 'one more card' : 'two cards'} ${where.en}` };
      const e = sum(state.pick, eyes);
      return state.asked === 2 ? { de: `${e} Augen weglegen, oder anders wählen?`, en: `Put ${e} card points away, or choose again?` } : { de: `${e} Augen weitergeben, oder anders wählen?`, en: `Pass on ${e} card points, or choose again?` };
    }
    if (phase === 'tausch') {
      const [first, second] = defenders(state);
      if (seat === declarer) return { de: `{s${first}} und {s${second}} sehen deine Karten und tauschen untereinander`, en: `{s${first}} and {s${second}} see your cards and swap among themselves` };
      if (seat < 0) return { de: `{s${first}} und {s${second}} tauschen ihre Karten untereinander`, en: `{s${first}} and {s${second}} swap cards among themselves` };
      const m = mateOf(state, seat);
      if (!myTurn) return { de: `${who.de} sortiert eure Karten${state.swap.asked ? '' : ', danach bist du dran'}`, en: `${who.en} is sorting your cards${state.swap.asked ? '' : ', then it is your turn'}` };
      if (state.swap.n >= SWAPS) return { de: 'Zehnmal getauscht, mehr geht nicht', en: 'Ten swaps, that is the limit' };
      return state.swap.pick ? { de: `Welche Karte von {s${m}} dafür?`, en: `Which card of {s${m}} in return?` }
        : { de: `Tausch mit {s${m}}: Wähle eine eigene Karte`, en: `Swap with {s${m}}: choose one of your cards` };
    }
    if (phase === 'schenken') return myTurn ? { de: `{s${mateOf(state, seat)}} will aufgeben. Einverstanden?`, en: `{s${mateOf(state, seat)}} wants to give up. Do you agree?` }
      : { de: `${who.de} überlegt, ob das Spiel verloren ist`, en: `${who.en} considers whether the game is lost` };
    if (phase === 'geschenk') {
      if (!myTurn) return { de: `${who.de} überlegt: annehmen oder Schneider versuchen?`, en: `${who.en} considers: accept or go for Schneider?` };
      // Einfach gewonnen reicht nicht, wenn höher gereizt wurde.
      const v = draftValue(state, { game, ...state.ann });
      return v.value < bid.value ? { de: `Achtung: Einfach zählt dein Spiel nur ${v.value}, gereizt sind ${bid.value}. Du brauchst Schneider`, en: `Careful: a simple win is only worth ${v.value} against your bid of ${bid.value}. You need Schneider` }
        : { de: 'Die Gegenspieler geben auf. Nimmst du an?', en: 'The defenders give up. Do you accept?' };
    }

    if (phase === 'ansage') {
      if (!myTurn) return { de: `${who.de} sagt gleich das Spiel an`, en: `${who.en} is about to announce the game` };
      if (!draft.game) return { de: `Was spielst du? Gereizt sind ${bid.value}`, en: `What do you play? You bid ${bid.value}` };
      const warn = overbidNote(state, draft);
      if (warn) return warn;
      if (draft.revolution) return { de: 'Revolution: Du darfst keinen Stich machen, und die Gegner sortieren ihre Karten passend zu deinen', en: 'Revolution: you must not take a trick, and the defenders arrange their cards to suit yours' };
      if (draft.game === 'N') return draft.ouvert ? { de: 'Null ouvert: Du darfst keinen Stich machen, und alle sehen deine Karten', en: 'Null Ouvert: you must not take a trick, and everyone sees your cards' } : { de: 'Null: Du darfst keinen einzigen Stich machen', en: 'Null: you must not take a single trick' };
      if (draft.ouvert) return { de: 'Ouvert: Du musst alle Stiche machen, mit offenen Karten', en: 'Ouvert: you must take every trick, with your cards open' };
      if (draft.schwarz) return { de: 'Schwarz angesagt: Du musst alle zehn Stiche machen', en: 'Schwarz announced: you must take all ten tricks' };
      if (draft.spitze) return { de: `Spitze: Du brauchst ${draft.schneider ? 90 : 61} Augen, und ${lowName(draft.game).de.replace(/^den Karo-Buben/, 'der Karo-Bube')} muss den letzten Stich holen`, en: `Spitze: you need ${draft.schneider ? 90 : 61} card points, and the ${lowName(draft.game).en} has to win the last trick` };
      if (draft.schneider) return { de: 'Schneider angesagt: Du brauchst 90 Augen', en: 'Schneider announced: you need 90 card points' };
      const n = NAME[draft.game];
      return { de: `${n.de}: Du brauchst 61 von 120 Augen`, en: `${n.en}: you need 61 of 120 card points` };
    }

    if (phase === 'kontra') {
      const n = gameName(game, state.hand, state.ann);
      return myTurn ? { de: `${n.de} ist angesagt. Hältst du dagegen?`, en: `${n.en} is announced. Do you double?` } : { de: `${who.de} überlegt, ob Kontra lohnt`, en: `${who.en} considers doubling` };
    }
    if (phase === 're') return myTurn ? { de: 'Kontra! Bleibst du dabei und sagst Re?', en: 'Doubled! Do you redouble?' } : { de: `${who.de} überlegt, ob Re kommt`, en: `${who.en} considers redoubling` };
    if (phase === 'bock') return myTurn ? { de: 'Re! Legst du mit Bock nach?', en: 'Redoubled! Do you answer with Bock?' } : { de: `${who.de} überlegt, ob noch ein Bock kommt`, en: `${who.en} considers saying Bock` };
    if (phase === 'hirsch') return myTurn ? { de: 'Bock! Antwortest du mit Hirsch?', en: 'Bock! Do you answer with Hirsch?' } : { de: `${who.de} überlegt, ob noch ein Hirsch kommt`, en: `${who.en} considers saying Hirsch` };
    if (phase === 'end') return { de: 'Runde beendet', en: 'Round over' };

    /* Stiche */
    if (state.trick.length === 3) {
      const i = kit.trickWinner(state.trick.map((x) => x.card), strength(state));
      const w = state.trick[i].seat;
      return w === seat ? { de: 'Dein Stich', en: 'Your trick' } : { de: `Stich für {s${w}}`, en: `{s${w}} takes the trick` };
    }
    if (!myTurn) return { de: `${who.de} ist dran`, en: `${who.en} to play` };
    if (!state.trick.length) {
      if (game === 'N') return seat === declarer ? { de: 'Du spielst aus. Bleib niedrig', en: 'You lead. Stay low' } : { de: 'Du spielst aus. Zwing den Alleinspieler zu einem Stich', en: 'You lead. Force the declarer to take a trick' };
      if (game === 'R') return { de: 'Du spielst aus. Wenig Augen sind gut', en: 'You lead. Few points are good' };
      return { de: 'Du spielst aus', en: 'You lead' };
    }
    const lead = state.trick[0].card;
    const g = group(lead, game);
    const what = g === 'T' ? { de: 'Trumpf', en: 'trumps' } : { de: SUIT_NAMES[g].de, en: SUIT_NAMES[g].en.toLowerCase() };
    const must = state.hands[seat].some((c) => group(c, game) === g);
    const text = canKontra(state, seat) ? { de: `Kontra geht nur noch jetzt. ${must ? `Sonst ${what.de} bedienen` : `Du hast ${g === 'T' ? 'keinen Trumpf' : `kein ${what.de}`}`}`, en: `Last chance to double. ${must ? `Otherwise follow ${what.en}` : `You have no ${what.en}`}` } : must ? { de: `Du bist dran: ${what.de} bedienen`, en: `Your turn: follow ${what.en}` } : { de: `Du hast kein ${what.de}: freie Wahl`, en: `You have no ${what.en}: play anything` };
    if (g === 'T' && !must && !canKontra(state, seat)) Object.assign(text, { de: 'Du hast keinen Trumpf: freie Wahl', en: 'You have no trumps: play anything' });
    // Letzter im Stich und der Partner liegt vorn: der Moment zum Schmieren.
    if (state.trick.length === 2 && declarer !== null && seat !== declarer && game !== 'N') {
      const w = state.trick[kit.trickWinner(state.trick.map((x) => x.card), power(game))].seat;
      if (w !== declarer) { text.de += '. Dein Partner liegt vorn, gib ihm Augen'; text.en += '. Your partner is winning, add card points'; }
    }
    return text;
  }

  /* ---------------------------------------------------------------- */
  /* Zu viert: Der Geber setzt aus, die drei anderen spielen zu dritt.  */
  /* state = { sits: [Vorhand, Mittelhand, Hinterhand], out, inner }    */
  /* ---------------------------------------------------------------- */
  const SEAT_KEYS = new Set(['seat', 'owner', 'by', 'winner', 'totalSeat']);
  /** Übersetzt innere Sitznummern in die am Tisch, auch in Texten mit {s0}. */
  const outward = (x, sits) => {
    if (typeof x === 'string') return x.replace(/\{s([012])\}/g, (_, n) => `{s${sits[n]}}`);
    if (Array.isArray(x)) return x.map((y) => outward(y, sits));
    if (!x || typeof x !== 'object') return x;
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, SEAT_KEYS.has(k) && typeof v === 'number' ? sits[v] : outward(v, sits)]));
  };
  const spread = (list, state, idle) => [0, 1, 2, 3].map((s) => (s === state.out ? idle : list[state.sits.indexOf(s)]));
  const inside = (state, seat) => (seat === state.out ? -1 : state.sits.indexOf(seat));
  const wrap = (ctx, sits) => ({ ...ctx, emit: (e) => ctx.emit(outward(e, sits)) });
  const four = {
    setup(ctx) {
      const sits = [1, 2, 3].map((n) => (ctx.dealer + n) % 4);
      const totals = sits.map((s) => ctx.totals?.[s] || 0);
      return { sits, out: ctx.dealer, inner: three.setup({ ...wrap(ctx, sits), dealer: 2, players: 3, table: 4, totals }) };
    },
    turn(state) { const t = three.turn(state.inner); return t === null ? null : state.sits[t]; },
    auto: (state) => three.auto(state.inner),
    legal: (state, seat) => (seat === state.out ? [] : three.legal(state.inner, inside(state, seat))),
    apply(state, seat, actionId, ctx) { three.apply(state.inner, seat === null ? null : inside(state, seat), actionId, wrap(ctx, state.sits)); },
    foul(state, seat) { if (seat !== state.out) three.foul(state.inner, inside(state, seat)); },
    explain: (state, seat, actionId) => outward(three.explain(state.inner, inside(state, seat), actionId), state.sits),
    result(state) {
      const r = three.result(state.inner);
      if (!r) return null;
      const out = outward(r, state.sits);
      const { declarer, seeger } = state.inner;
      const lost = declarer !== null && state.inner.game !== 'R' && !r.winners.includes(declarer);
      out.points = spread(r.points, state, 0);
      out.winners = r.winners.map((s) => state.sits[s]);
      out.aside = [state.out];
      if ('nextDealer' in r) out.nextDealer = state.out;   // Am Vierertisch gibt, wer aussetzt
      if (lost && seeger) {   // Am Vierertisch 30 statt 40, dafür auch für den Geber
        const extra = 30 * stake(state.inner);
        out.points = out.points.map((p, s) => (s === state.sits[declarer] ? p : extra));
        out.winners.push(state.out);
        out.aside = [];
        out.notes = [{ de: `Alle anderen bekommen ${extra} Punkte, auch der Geber.`, en: `Everyone else gets ${extra} points, including the dealer.` }, ...out.notes.slice(1)];
      }
      return out;
    },
    view(state, seat) {
      const idle = seat === state.out;
      const v = outward(three.view(state.inner, idle ? -1 : inside(state, seat)), state.sits);
      const rest = { cards: 0, tricks: 0, points: 0, badges: [{ text: { de: 'setzt aus', en: 'sits out' }, tone: 'muted' }] };
      v.seats = spread(v.seats, state, rest);
      if (idle && v.phase === 'reizen') v.prompt = { de: `Du setzt aus. ${v.prompt.de}`, en: `You sit out. ${v.prompt.en}` };
      v.idle = idle;
      if (idle) v.tip = { de: 'Zu viert setzt immer der Geber aus. In der nächsten Runde spielst du wieder mit.', en: 'With four at the table the dealer sits out. You play again in the next round.' };
      return v;
    },
    determinize(state, seat, rng) { return { ...clone(state), inner: three.determinize(state.inner, inside(state, seat), rng) }; },
  };

  const pick = (state) => (state.sits ? four : three);
  return {
    setup: (ctx) => (ctx.players === 4 ? four : three).setup(ctx),
    ...Object.fromEntries(['turn', 'auto', 'legal', 'apply', 'foul', 'explain', 'result', 'view', 'determinize'].map((fn) => [fn, (state, ...rest) => pick(state)[fn](state, ...rest)])),
  };
};
