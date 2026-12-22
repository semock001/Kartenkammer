/*
 * Skat nach der Internationalen Skatordnung (ISkO).
 *
 * Ablauf einer Runde:
 *   reizen → skat (aufnehmen oder Hand) → druecken → ansage → [kontra → re] → play → end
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
  /** Nullwerte: [mit Skat, Hand, ouvert, ouvert Hand] */
  const NULLS = [23, 35, 46, 59];
  const nullValue = (hand, ouvert) => NULLS[(hand ? 1 : 0) + (ouvert ? 2 : 0)];

  const ORDER = { 7: 0, 8: 1, 9: 2, Q: 3, K: 4, T: 5, A: 6 };
  const NULL_ORDER = { 7: 0, 8: 1, 9: 2, T: 3, J: 4, Q: 5, K: 6, A: 7 };
  const JACKS = { D: 0, H: 1, S: 2, C: 3 };

  /** Alle Reizwerte: jedes Vielfache eines Grundwerts, das ein Spiel wert sein kann, und die Nullwerte. */
  const BIDS = (() => {
    const set = new Set(NULLS);
    for (const s of SUITS) for (let k = 2; k <= 18; k++) set.add(BASE[s] * k);
    for (let k = 2; k <= 11; k++) set.add(BASE.G * k);
    return [...set].sort((a, b) => a - b);
  })();
  const nextBid = (value) => BIDS.find((b) => b > value) ?? null;

  /** Farbgruppe einer Karte: 'T' ist Trumpf, sonst die Farbe. */
  const group = (card, game) => {
    if (game === 'N') return suit(card);
    return rank(card) === 'J' || suit(card) === game ? 'T' : suit(card);
  };

  /** Stärke im Stich. -1: kann nicht stechen. */
  const power = (game) => (card, lead) => {
    if (game === 'N') return suit(card) === suit(lead) ? NULL_ORDER[rank(card)] : -1;
    if (rank(card) === 'J') return 200 + JACKS[suit(card)];
    if (suit(card) === game) return 100 + ORDER[rank(card)];
    return group(lead, game) === suit(card) ? ORDER[rank(card)] : -1;
  };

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
  function levels(run, { hand, ann, schneider, schwarz }) {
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
    if (ann.ouvert) out.push([{ de: 'Ouvert', en: 'Ouvert' }, 1]);
    return out;
  }
  const factor = (list) => sum(list, (x) => x[1]);

  /** Endabrechnung eines normalen Spiels (nicht Ramsch, nicht eingepasst). */
  function settle(state) {
    const { declarer, game, hand, ann, kontra } = state;
    const bid = state.bid.value;
    const taken = state.tricks[declarer];
    if (game === 'N') {
      const won = taken === 0;
      const value = nullValue(hand, ann.ouvert);
      return { won, base: value, factor: 1, value, steps: [], overbid: false, own: null, points: value * kontra * (won ? 1 : -2) };
    }
    const own = state.eyes[declarer] + skatEyes(state);
    const cards = state.played[declarer].concat(state.hands[declarer], state.skat);
    const steps = levels(exactRun(cards, game), {
      hand, ann, schneider: own >= 90 || own <= 30, schwarz: taken === 10 || taken === 0,
    });
    const missed = ann.schwarz ? taken < 10 : ann.schneider ? own < 90 : false;
    let f = factor(steps);
    let won = own >= 61 && !missed;
    const overbid = BASE[game] * f < bid;
    if (overbid) { won = false; f = Math.ceil(bid / BASE[game]); }
    const value = BASE[game] * f;
    return { won, base: BASE[game], factor: f, value, steps, overbid, missed, own, points: value * kontra * (won ? 1 : -2) };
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
  function hint(cards, first) {
    const p = chances(cards, first);
    for (const least of [0.62, 0.45]) {
      let best = null;
      for (const g of [...SUITS, 'G', 'N']) {
        if (p[g] < least) continue;
        const run = g === 'N' ? null : exactRun(cards, g);
        const limit = run ? BASE[g] * (run.n + 1) : NULLS[0];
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
  function sortHand(cards, game) {
    const kind = game || 'G';
    const groups = {};
    for (const c of cards) (groups[group(c, kind)] ||= []).push(c);
    const p = power(kind);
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
    const de = n.de + (hand ? ' Hand' : '');
    const en = n.en + (hand ? ' Hand' : '');
    if (game === 'N') return ann.ouvert ? { de: `Null ouvert${hand ? ' Hand' : ''}`, en: `Null Ouvert${hand ? ' Hand' : ''}` } : { de, en };
    if (ann.ouvert) return { de: `${de} ouvert`, en: `${en} Ouvert` };
    if (ann.schwarz) return { de: `${de}, Schwarz angesagt`, en: `${en}, Schwarz announced` };
    if (ann.schneider) return { de: `${de}, Schneider angesagt`, en: `${en}, Schneider announced` };
    return { de, en };
  }

  /** Muss Null offen gespielt werden, damit es den Reizwert erreicht? */
  const nullNeedsOpen = (state) => nullValue(state.hand, false) < state.bid.value;
  const nullPossible = (state) => nullValue(state.hand, true) >= state.bid.value;

  /** Wert eines Entwurfs, soweit der Alleinspieler ihn kennt. Beim Handspiel ist der Skat unbekannt. */
  function draftValue(state, draft) {
    const { declarer, hand } = state;
    if (draft.game === 'N') { const v = nullValue(hand, draft.ouvert); return { base: v, factor: 1, value: v, max: v }; }
    const cards = state.hands[declarer].concat(hand ? [] : state.skat);
    const steps = (n, all) => n + 1 + (hand ? 1 : 0)
      + (draft.schneider ? 2 : all ? 1 : 0) + (draft.schwarz ? 2 : all ? 1 : 0) + (draft.ouvert ? 1 : 0);
    const base = BASE[draft.game];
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
    state.phase = 'play';
    state.turn = forehand(state);
    if (isOpen(state)) ctx.emit({ type: 'flip' });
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
    else if (state.ramsch) {
      state.game = 'R';
      ctx.emit({ type: 'say', sound: 'announce', seat: forehand(state), text: { de: 'Dann Ramsch!', en: 'Ramsch it is!' } });
      startPlay(state, ctx);
    } else state.phase = 'end';
  }

  const T = {
    pass: { de: 'Passe', en: 'Pass' },
    chooseGame: { de: 'Welches Spiel?', en: 'Which game?' },
    extra: { de: 'Zusätzlich ansagen', en: 'Also announce' },
  };

  const three = {
    setup(ctx) {
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
      const dealer = ctx.dealer;
      const v = (dealer + 1) % 3;
      const m = (dealer + 2) % 3;
      ctx.emit({ type: 'deal' });
      return {
        phase: 'reizen', dealer, turn: m,
        seeger: ctx.options.wertung !== 'isko', ramsch: !!ctx.options.ramsch, allowKontra: !!ctx.options.kontra,
        hands: [0, 1, 2].map((s) => cards.slice(s * 10, s * 10 + 10)), skat: cards.slice(30),
        bid: { value: 0, stage: 1, speaker: m, listener: v, ask: 'say', said: [null, null, null], top: [0, 0, 0] },
        declarer: null, hand: false, pick: [], fresh: [], draft: noDraft(),
        game: null, ann: { schneider: false, schwarz: false, ouvert: false }, kontra: 1, kontraBy: null, asked: 0,
        trick: [], tricks: [0, 0, 0], eyes: [0, 0, 0], played: [[], [], []], voids: [[], [], []], last: null,
      };
    },

    explain,

    turn: (state) => (state.phase === 'end' ? null : state.turn),

    auto: (state) => (state.trick.length === 3 ? { id: 'collect', delay: 1200 } : null),

    legal(state, seat) {
      if (seat !== state.turn || state.phase === 'end' || state.trick.length === 3) return [];
      const { phase, bid, draft, hand } = state;

      if (phase === 'reizen') {
        const pass = { id: 'pass', label: T.pass, tone: 'muted' };
        const own = hint(state.hands[seat], seat === forehand(state));
        const tone = (value) => (own && own.good && value <= own.limit ? 'gold' : 'blue');   // Gold nur, wenn das Blatt es hergibt
        if (tone(bid.ask === 'hold' ? bid.value : nextBid(bid.value) ?? 999) !== 'gold') pass.tone = 'gold';
        if (bid.ask === 'hold') return [{ id: `hold:${bid.value}`, label: { de: `Ja, ${bid.value} halte ich`, en: `Yes, I hold ${bid.value}` }, tone: tone(bid.value) }, pass];
        const next = nextBid(bid.value);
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

      if (phase === 'druecken') {
        const out = sortHand(state.hands[seat], null).map((card) => ({ id: `wahl:${card}`, card, selected: state.pick.includes(card) }));
        if (state.pick.length === 2) out.push({ id: 'druecken', label: { de: 'Diese beiden drücken', en: 'Discard these two' }, tone: 'gold' });
        return out;
      }

      if (phase === 'ansage') {
        const games = ['C', 'S', 'H', 'D', 'G'];
        if (nullPossible(state)) games.push('N');
        const out = games.map((g) => ({
          id: `spiel:${g}`, icon: g, group: T.chooseGame, selected: draft.game === g,
          label: g === 'N' && nullNeedsOpen(state) ? { de: 'Null ouvert', en: 'Null Ouvert' } : NAME[g],
        }));
        if (draft.game === 'N' && !nullNeedsOpen(state)) out.push({ id: 'zusatz:ouvert', label: { de: 'Ouvert (Karten offen)', en: 'Ouvert (cards open)' }, group: T.extra, selected: draft.ouvert });
        if (draft.game && draft.game !== 'N' && hand) {
          out.push({ id: 'zusatz:schneider', label: { de: 'Schneider', en: 'Schneider' }, group: T.extra, selected: draft.schneider });
          out.push({ id: 'zusatz:schwarz', label: { de: 'Schwarz', en: 'Schwarz' }, group: T.extra, selected: draft.schwarz });
          out.push({ id: 'zusatz:ouvert', label: { de: 'Ouvert (Karten offen)', en: 'Ouvert (cards open)' }, group: T.extra, selected: draft.ouvert });
        }
        if (draft.game) {
          const n = gameName(draft.game, hand, draft);
          out.push({ id: 'ansagen', label: { de: `${n.de} spielen`, en: `Play ${n.en}` }, tone: 'gold' });
        }
        out.push({ id: 'zurueck', label: hand ? { de: 'Doch den Skat aufnehmen', en: 'Pick up the skat after all' } : { de: 'Anders drücken', en: 'Change the discard' }, tone: 'muted' });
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
      return playable(state, seat).map((card) => ({ id: `play:${card}`, card }));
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
          return;
        case 'zusatz':
          draft[arg] = !draft[arg];
          if (draft.game === 'N') return;
          // Schwarz schließt Schneider ein, Ouvert schließt beides ein.
          if (draft[arg]) { if (arg !== 'schneider') draft.schneider = true; if (arg === 'ouvert') draft.schwarz = true; }
          else { if (arg !== 'ouvert') draft.ouvert = false; if (arg === 'schneider') draft.schwarz = false; }
          return;
        case 'ansagen': {
          state.game = draft.game;
          state.ann = { schneider: draft.schneider, schwarz: draft.schwarz, ouvert: draft.ouvert };
          state.draft = noDraft();
          state.fresh = [];
          ctx.emit({ type: 'say', sound: 'announce', seat, text: gameName(state.game, state.hand, state.ann) });
          if (state.allowKontra) { state.phase = 'kontra'; state.asked = 0; state.turn = defenders(state)[0]; } else startPlay(state, ctx);
          return;
        }

        /* --- Kontra und Re --- */
        case 'kontra':
          state.kontra = 2;
          state.kontraBy = seat;
          state.phase = 're';
          state.turn = state.declarer;
          ctx.emit({ type: 'say', sound: 'double', seat, text: { de: 'Kontra!', en: 'Double!' } });
          return;
        case 're':
          state.kontra = 4;
          ctx.emit({ type: 'say', sound: 'redouble', seat, text: { de: 'Re!', en: 'Redouble!' } });
          startPlay(state, ctx);
          return;
        case 'weiter':
          if (state.phase === 'kontra' && state.asked === 0) { state.asked = 1; state.turn = defenders(state)[1]; } else startPlay(state, ctx);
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
          const winner = state.trick[kit.trickWinner(cards, power(state.game))].seat;
          let gain = sum(cards, eyes);
          state.last = { winner, cards: state.trick };
          state.trick = [];
          state.tricks[winner] += 1;
          state.turn = winner;
          const count = sum(state.tricks);
          if (state.game === 'R' && count === 10) {
            gain += skatEyes(state);
            ctx.emit({ type: 'bonus', seat: winner, text: { de: 'Der Skat kommt dazu', en: 'Plus the skat' }, value: skatEyes(state) });
          }
          state.eyes[winner] += gain;
          ctx.emit({ type: 'trick', seat: winner, value: gain });
          if (state.declarer !== null && state.game !== 'N') {
            const solo = winner === state.declarer;
            const now = solo ? state.eyes[winner] : sum(defenders(state), (s) => state.eyes[s]);
            const crossed = (n) => now >= n && now - gain < n;
            if (crossed(90)) ctx.emit({ type: 'bonus', sound: 'announce', seat: winner, text: { de: 'Schneider!', en: 'Schneider!' }, value: 1 });
            else if (!solo && crossed(60)) ctx.emit({ type: 'bonus', seat: winner, text: { de: 'Spiel gekippt', en: 'Contract broken' }, value: now });
          }
          if (count === 10 || (state.game === 'N' && winner === state.declarer)) { state.phase = 'end'; ctx.emit({ type: 'flip' }); }
        }
      }
    },

    result(state) {
      if (state.phase !== 'end') return null;
      const { declarer, game, bid } = state;
      const points = [0, 0, 0];

      if (game === null) {
        return {
          points, winners: [],
          title: { de: 'Eingepasst, niemand wollte spielen', en: 'Passed in, nobody wanted to play' },
          lines: [{ label: { de: 'Alle drei haben gepasst', en: 'All three passed' }, value: '0' }],
          total: '0',
        };
      }

      if (game === 'R') {
        const swept = state.tricks.indexOf(10);
        if (swept >= 0) {
          points[swept] = 120;
          return {
            points, winners: [swept],
            title: { de: 'Durchmarsch! Alle Stiche im Ramsch', en: 'Clean sweep! Every trick in Ramsch' },
            lines: [{ label: { de: 'Durchmarsch', en: 'Clean sweep' }, value: '120' }],
            total: '120',
          };
        }
        const most = Math.max(...state.eyes);
        const virgin = state.tricks.includes(0) ? 2 : 1;
        const losers = [0, 1, 2].filter((s) => state.eyes[s] === most);
        for (const s of losers) points[s] = -most * virgin;
        const lines = [{ label: { de: 'Meiste Augen', en: 'Most card points' }, value: String(most) }];
        if (virgin > 1) lines.push({ label: { de: 'Jungfrau: jemand blieb ohne Stich', en: 'Virgin: someone took no trick' }, value: '× 2' });
        lines.push({ label: { de: 'Im Ramsch sind das Minuspunkte', en: 'In Ramsch these count against you' }, value: `−${most * virgin}` });
        return {
          points, winners: [0, 1, 2].filter((s) => !losers.includes(s)),
          title: losers.length > 1 ? { de: `Ramsch verloren mit je ${most} Augen`, en: `Ramsch lost with ${most} card points each` } : { de: `Ramsch verloren mit ${most} Augen`, en: `Ramsch lost with ${most} card points` },
          lines, total: String(-most * virgin),
        };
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
      if (state.kontra > 1) lines.push({ label: state.kontra === 4 ? { de: 'Kontra und Re', en: 'Doubled and redoubled' } : { de: 'Kontra', en: 'Doubled' }, value: `× ${state.kontra}` });
      if (!r.won) lines.push({ label: { de: 'Verloren zählt doppelt', en: 'Lost games count double' }, value: '× −2' });
      points[declarer] = r.points;
      if (state.seeger) {
        points[declarer] += r.won ? 50 : -50;
        lines.push(r.won
          ? { label: { de: 'Seeger-Fabian: Spiel gewonnen', en: 'Seeger-Fabian: game won' }, value: '+ 50' }
          : { label: { de: 'Seeger-Fabian: Spiel verloren', en: 'Seeger-Fabian: game lost' }, value: '− 50' });
        if (!r.won) {
          for (const s of others) points[s] = 40;
          notes.push({ de: 'Jeder Gegenspieler bekommt 40 Punkte.', en: 'Each defender gets 40 points.' });
        }
      }
      let title;
      const own = r.own;
      if (game === 'N') title = r.won ? { de: `${name.de} gewonnen, kein Stich`, en: `${name.en} won, not a single trick` } : { de: `${name.de} verloren, ein Stich ging an den Alleinspieler`, en: `${name.en} lost, the declarer took a trick` };
      else if (r.overbid) title = { de: `${name.de} überreizt, ${own} zu ${120 - own} Augen`, en: `${name.en} overbid, ${own} to ${120 - own}` };
      else if (r.missed && own >= 61) title = { de: `${name.de} verloren, Ansage verfehlt mit ${own} Augen`, en: `${name.en} lost, announcement missed with ${own}` };
      else {
        const all = state.tricks[declarer] === 10 || state.tricks[declarer] === 0;
        const extra = all ? ', Schwarz' : own >= 90 || own <= 30 ? ', Schneider' : '';
        title = { de: `${name.de} ${r.won ? 'gewonnen' : 'verloren'}${extra}, ${own} zu ${120 - own} Augen`, en: `${name.en} ${r.won ? 'won' : 'lost'}${extra}, ${own} to ${120 - own}` };
      }
      const lead = (t) => ({ de: `{s${declarer}}: ${t.de}`, en: `{s${declarer}}: ${t.en}` });
      return { points, winners: r.won ? [declarer] : others, title: lead(title), lines, notes, total: String(points[declarer]), totalSeat: declarer };
    },

    view(state, seat) {
      const { phase, declarer, game, bid, draft } = state;
      const myTurn = seat >= 0 && phase !== 'end' && seat === state.turn && state.trick.length < 3;
      const solo = declarer !== null && seat === declarer;
      const over = phase === 'end';

      /* Zonen */
      const zones = [];
      for (const s of [0, 1, 2]) {
        const cards = state.hands[s];
        const visible = s === seat || over || (s === declarer && isOpen(state));
        const kind = game || (s === seat && solo ? draft.game : null);
        zones.push({
          id: `hand${s}`, kind: 'hand', owner: s,
          cards: visible ? sortHand(cards, kind).map((c) => show(c, s === seat && solo && phase === 'druecken' && state.fresh.includes(c) ? { mark: '+' } : undefined)) : hide(cards.length, `h${s}-`),
        });
      }
      zones.push({ id: 'trick', kind: 'trick', cards: state.trick.map((x) => show(x.card, { by: x.seat })) });
      if (over && state.skat.length) zones.push({ id: 'skat', kind: 'row', label: { de: 'Skat', en: 'Skat' }, cards: state.skat.map((c) => show(c)) });
      else if (state.skat.length) {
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
      } else if (game === 'N') score = fixed({ value: nullValue(state.hand, state.ann.ouvert) });
      else if (game && game !== 'R') {
        let f;
        let exact = over;
        if (over) f = settle(state).factor;
        else {
          const run = matadors(game, ownerSeenBy(state, seat));
          const mine = state.eyes[declarer] + (solo && !state.hand ? skatEyes(state) : 0);
          const theirs = sum(defenders(state), (s) => state.eyes[s]);
          f = factor(levels(run, { hand: state.hand, ann: state.ann, schneider: mine >= 90 || theirs >= 90, schwarz: false }));
          exact = run.exact;
        }
        score = { left: BASE[game], right: f * state.kontra, op: '×', total: BASE[game] * f * state.kontra, leftLabel: label(game), rightLabel: state.kontra > 1 ? { de: `Stufen mal ${state.kontra} (Kontra)`, en: `Multiplier times ${state.kontra} (doubled)` } : grades(exact) };
      }

      /* Fakten und Augen */
      const facts = [];
      if (game) facts.push({ label: { de: 'Spiel', en: 'Game' }, value: gameName(game, state.hand, state.ann), ...(game === 'R' ? {} : { icon: game }) });
      if (bid.value) facts.push({ label: phase === 'reizen' ? { de: 'Gereizt bis', en: 'Bidding at' } : { de: 'Reizwert', en: 'Bid' }, value: String(bid.value) });
      if (declarer !== null) facts.push({ label: { de: 'Alleinspieler', en: 'Declarer' }, seat: declarer });
      if (solo && !state.hand && game && game !== 'N' && !over) facts.push({ label: { de: 'Gedrückt', en: 'Discarded' }, value: { de: `${skatEyes(state)} Augen`, en: `${skatEyes(state)} points` } });
      let meters = null;
      if (game === 'R') meters = [0, 1, 2].map((s) => ({ label: { de: 'Augen', en: 'Card points' }, value: state.eyes[s], max: 120, seat: s }));
      else if (game && game !== 'N') {
        const both = sum(defenders(state), (s) => state.eyes[s]);
        const goal = state.ann.schneider ? 90 : 61;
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
        if (s === state.kontraBy) out.push({ text: { de: 'Kontra', en: 'Double' }, tone: 'red' });
        if (s === declarer && state.kontra === 4) out.push({ text: { de: 'Re', en: 'Redouble' }, tone: 'red' });
        return out;
      };

      return {
        phase,
        prompt: prompt(state, seat, myTurn),
        tip: myTurn ? tip(state, seat) : null,
        seats: [0, 1, 2].map((s) => ({ cards: state.hands[s].length, tricks: state.tricks[s], points: state.eyes[s], badges: badges(s) })),
        zones, facts, score, meters: meters || [],
        lastTrick: state.last && { winner: state.last.winner, cards: state.last.cards.map((x) => show(x.card, { by: x.seat })) },
      };
    },

    /**
     * Verteilt alles neu, was seat nicht wissen kann, und zwar gleichverteilt
     * über alle Verteilungen, die zu den bisher gezeigten Fehlfarben passen.
     */
    determinize(state, seat, rng) {
      const s = clone(state);
      if (seat !== s.declarer) { s.pick = []; s.fresh = []; s.draft = noDraft(); }
      const knowsSkat = s.declarer !== null && seat === s.declarer && !s.hand && s.phase !== 'skat';
      const secret = [0, 1, 2].filter((p) => p !== seat && !(p === s.declarer && isOpen(s)));
      const pool = secret.flatMap((p) => s.hands[p]).concat(knowsSkat ? [] : s.skat);
      const skatSize = knowsSkat ? 0 : s.skat.length;
      const [a, b] = secret;
      const sizeA = a === undefined ? 0 : s.hands[a].length;
      const blocked = (p, card) => p === undefined || s.voids[p].includes(group(card, s.game));
      if (secret.length === 3) { // Zuschauer: niemandes Blatt ist bekannt
        const cards = kit.shuffle(pool, rng);
        for (const p of secret) s.hands[p] = cards.splice(0, s.hands[p].length);
        s.skat = cards;
        return s;
      }
      // Klassen: 0 = nur Skat, 1 = nur a, 2 = nur b, 3 = beide (jeweils oder Skat)
      const cls = [[], [], [], []];
      for (const c of kit.shuffle(pool, rng)) cls[(s.game && blocked(a, c) ? 0 : a === undefined ? 0 : 1) + (s.game && blocked(b, c) ? 0 : b === undefined ? 0 : 2)].push(c);
      const choose = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
      const cases = [];
      let total = 0;
      const left = skatSize - cls[0].length;
      for (let x = 0; x <= left; x++) {
        for (let y = 0; x + y <= left; y++) {
          const z = left - x - y;
          const needA = sizeA - (cls[1].length - x);
          const ways = choose(cls[1].length, x) * choose(cls[2].length, y) * choose(cls[3].length, z) * choose(cls[3].length - z, needA);
          if (ways > 0) { total += ways; cases.push([ways, x, y, z, needA]); }
        }
      }
      let r = rng() * total;
      let pickCase = cases[cases.length - 1];
      for (const c of cases) { r -= c[0]; if (r < 0) { pickCase = c; break; } }
      const [, x, y, z, needA] = pickCase;
      const skat = cls[0].concat(cls[1].slice(0, x), cls[2].slice(0, y), cls[3].slice(0, z));
      const free = cls[3].slice(z);
      if (a !== undefined) s.hands[a] = cls[1].slice(x).concat(free.slice(0, needA));
      if (b !== undefined) s.hands[b] = cls[2].slice(y).concat(free.slice(needA));
      if (!knowsSkat) s.skat = skat;
      return s;
    },
  };

  /* ---------------------------------------------------------------- */
  /* Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt */
  /* ---------------------------------------------------------------- */
  /** Wie weit trägt das eigene Blatt beim Reizen? */
  function reach(state, seat, need) {
    const h = hint(state.hands[seat], seat === forehand(state));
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

  function tip(state, seat) {
    const { phase, bid, draft, declarer, game } = state;
    if (phase === 'reizen') {
      const r = reach(state, seat, bid.ask === 'hold' ? bid.value : nextBid(bid.value) ?? 999);
      if (bid.ask === 'hold') return { de: `${r.de} Mit Ja bleibst du im Rennen um das Alleinspiel.`, en: `${r.en} Yes keeps you in the race to play alone.` };
      return { de: `${r.de} Wer am höchsten bietet, spielt allein gegen die zwei anderen.`, en: `${r.en} The highest bidder plays alone against the other two.` };
    }
    if (phase === 'skat') return { de: 'Der Skat sind die zwei Karten in der Mitte. Meist lohnt es sich, sie zu nehmen.', en: 'The skat is the two cards in the middle. Picking them up is usually worth it.' };
    if (phase === 'druecken') return { de: 'Drücken heißt weglegen. Am besten werden dabei ganze Farben leer, dann kannst du dort trumpfen.', en: 'Discard so that a whole suit runs out, then you can trump it later.' };
    if (phase === 'ansage') return draft.game && draft.game !== 'N' ? { de: 'Oben siehst du, was dein Spiel wert ist: Grundwert mal Stufen.', en: 'At the top you see what your game is worth: base value times multiplier.' } : { de: 'Nimm die Farbe, von der du die meisten Karten hast. Buben sind immer Trumpf.', en: 'Take the suit you hold most cards of. Jacks are always trumps.' };
    if (phase === 'kontra' || phase === 're') return { de: 'Damit verdoppelt sich der Wert des Spiels, für beide Seiten.', en: 'This doubles the value of the game for both sides.' };
    if (phase !== 'play') return null;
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
    if (seat === declarer) return { de: 'Spiel hohe Trümpfe aus, damit die anderen ihre verlieren. Du brauchst 61 Augen.', en: 'Lead high trumps so the others lose theirs. You need 61 card points.' };
    return { de: 'Ihr spielt zu zweit gegen den Alleinspieler. 60 Augen reichen euch.', en: 'The two of you play against the declarer. 60 card points are enough.' };
  }

  /** Begründet einen Tipp in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, card] = actionId.split(/:(.*)/);
    if (verb === 'pass') return { de: 'dein Blatt gibt nicht mehr her', en: 'your hand is not worth more' };
    if (verb === 'bid' || verb === 'hold') return { de: 'das trägt dein Blatt', en: 'your hand supports it' };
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
  function prompt(state, seat, myTurn) {
    const { phase, bid, draft, declarer, game } = state;
    const who = { de: `{s${state.turn}}`, en: `{s${state.turn}}` };   // Die Oberfläche setzt den Namen ein

    if (phase === 'reizen') {
      const next = nextBid(bid.value);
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

    if (phase === 'ansage') {
      if (!myTurn) return { de: `${who.de} sagt gleich das Spiel an`, en: `${who.en} is about to announce the game` };
      if (!draft.game) return { de: `Was spielst du? Gereizt sind ${bid.value}`, en: `What do you play? You bid ${bid.value}` };
      const warn = overbidNote(state, draft);
      if (warn) return warn;
      if (draft.game === 'N') return draft.ouvert ? { de: 'Null ouvert: Du darfst keinen Stich machen, und alle sehen deine Karten', en: 'Null Ouvert: you must not take a trick, and everyone sees your cards' } : { de: 'Null: Du darfst keinen einzigen Stich machen', en: 'Null: you must not take a single trick' };
      if (draft.ouvert) return { de: 'Ouvert: Du musst alle Stiche machen, mit offenen Karten', en: 'Ouvert: you must take every trick, with your cards open' };
      if (draft.schwarz) return { de: 'Schwarz angesagt: Du musst alle zehn Stiche machen', en: 'Schwarz announced: you must take all ten tricks' };
      if (draft.schneider) return { de: 'Schneider angesagt: Du brauchst 90 Augen', en: 'Schneider announced: you need 90 card points' };
      const n = NAME[draft.game];
      return { de: `${n.de}: Du brauchst 61 von 120 Augen`, en: `${n.en}: you need 61 of 120 card points` };
    }

    if (phase === 'kontra') {
      const n = gameName(game, state.hand, state.ann);
      return myTurn ? { de: `${n.de} ist angesagt. Hältst du dagegen?`, en: `${n.en} is announced. Do you double?` } : { de: `${who.de} überlegt, ob Kontra lohnt`, en: `${who.en} considers doubling` };
    }
    if (phase === 're') return myTurn ? { de: 'Kontra! Bleibst du dabei und sagst Re?', en: 'Doubled! Do you redouble?' } : { de: `${who.de} überlegt, ob Re kommt`, en: `${who.en} considers redoubling` };
    if (phase === 'end') return { de: 'Runde beendet', en: 'Round over' };

    /* Stiche */
    if (state.trick.length === 3) {
      const i = kit.trickWinner(state.trick.map((x) => x.card), power(game));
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
    const text = must ? { de: `Du bist dran: ${what.de} bedienen`, en: `Your turn: follow ${what.en}` } : { de: `Du hast kein ${what.de}: freie Wahl`, en: `You have no ${what.en}: play anything` };
    if (g === 'T' && !must) Object.assign(text, { de: 'Du hast keinen Trumpf: freie Wahl', en: 'You have no trumps: play anything' });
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
      return { sits, out: ctx.dealer, inner: three.setup({ ...wrap(ctx, sits), dealer: 2, players: 3 }) };
    },
    turn(state) { const t = three.turn(state.inner); return t === null ? null : state.sits[t]; },
    auto: (state) => three.auto(state.inner),
    legal: (state, seat) => (seat === state.out ? [] : three.legal(state.inner, inside(state, seat))),
    apply(state, seat, actionId, ctx) { three.apply(state.inner, seat === null ? null : inside(state, seat), actionId, wrap(ctx, state.sits)); },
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
      if (lost && seeger) {   // Am Vierertisch 30 statt 40, dafür auch für den Geber
        out.points = out.points.map((p, s) => (s === state.sits[declarer] ? p : 30));
        out.winners.push(state.out);
        out.aside = [];
        out.notes = [{ de: 'Alle anderen bekommen 30 Punkte, auch der Geber.', en: 'Everyone else gets 30 points, including the dealer.' }];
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
    ...Object.fromEntries(['turn', 'auto', 'legal', 'apply', 'explain', 'result', 'view', 'determinize'].map((fn) => [fn, (state, ...rest) => pick(state)[fn](state, ...rest)])),
  };
};
