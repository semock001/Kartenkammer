/*
 * Speed und Spit: zwei Leute, keine Reihenfolge. Wer schneller ist, legt zuerst.
 *
 * hands[s][k] ist immer ein kleiner Stapel, die letzte Karte liegt oben:
 *   Speed   ein Platz der Hand mit einer oder keiner Karte. Nachgezogen wird auf denselben Platz, damit nichts verrutscht
 *   Spit    eine der fünf Reihen vor dem Spieler
 * zieh[s] sind die eigenen verdeckten Karten, mitte[j] die offenen Stapel, reserve[j] die verdeckten daneben (nur Speed).
 *
 * phase: bereit (alle sehen sich ihre Karten an) → start (drei, zwei, eins) → play → klopf (Spit: ein Stapel in der Mitte
 * für jeden) → ende. Geht nichts mehr, deckt der Schritt „neu“ frische Karten auf.
 *
 * Echtzeit: Eine Aktion heißt nach ihrer Karte („leg:H7.0“). Auf welchen Stapel sie geht, entscheidet sich erst beim
 * Legen, damit kein Tipp verloren geht, weil jemand anders gerade gelegt hat.
 */
export default (kit) => {
  const { rank, clone, sum } = kit;
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const last = (l) => l[l.length - 1];
  const FLIPS = 25;                       // Notbremse: so oft hintereinander neue Karten, ohne dass jemand legen kann
  const DEALS = 12;                       // Notbremse bei Spit: so oft wird neu ausgelegt
  /** Bedenkzeiten der KI in Millisekunden, je Stärke. */
  const TEMPO = { ruhig: 1.8, normal: 1, flott: 0.75, blitz: 0.55 };
  const LEGEN = [2800, 1800, 1100, 780]; const MERKEN = [900, 600, 380, 290]; const ZIEHEN = [900, 550, 330, 250]; const KLOPFEN = [2000, 1300, 850, 640];   // Stufe 4: so flink wie ein geübter Mensch, nicht flinker

  const joker = (c) => c[0] === 'X';
  const val = (c) => VALUE[rank(c)];
  /** Passt a auf b? */
  function fits(state, a, b) {
    if (joker(a) || joker(b)) return true; const d = Math.abs(val(a) - val(b));
    return d === 1 || (state.kreis && d === 12) || (state.gleich && d === 0);
  }
  const spots = (state, c) => state.mitte.map((_, j) => j).filter((j) => state.mitte[j].length && fits(state, c, last(state.mitte[j])));
  const tops = (state, seat) => state.hands[seat].map(last).filter(Boolean);
  const live = (state) => state.ablauf === 'zugleich';
  const spit = (state) => state.art === 'spit';
  const inHand = (state, seat) => sum(state.hands[seat], (p) => p.length);
  const left = (state, seat) => inHand(state, seat) + state.zieh[seat].length;

  /* ---------------------------------------------------------------- */
  /* Was geht?                                                         */
  /* ---------------------------------------------------------------- */
  const canLay = (state, seat) => tops(state, seat).some((c) => spots(state, c).length);
  const holes = (state, seat) => (state.selbst && !spit(state) && state.zieh[seat].length ? state.hands[seat].filter((p) => !p.length).length : 0);
  /** Spit: offene Karten, die auf einen freien Platz oder (als Hausregel) auf eine gleiche Karte rücken dürfen. */
  function shifts(state, seat) {
    if (!spit(state)) return []; const rows = state.hands[seat]; const out = [];
    rows.forEach((p, k) => { if (!p.length) return; const c = last(p); const free = p.length > 1 && !state.doppelt.includes(c) ? rows.findIndex((x) => !x.length) : -1; const twin = state.zusammen ? rows.findIndex((x, i) => i !== k && x.length && !joker(c) && !joker(last(x)) && val(last(x)) === val(c) && x.length >= p.length && (x.length > p.length || i < k)) : -1; if (twin >= 0) out.push({ card: c, to: twin }); else if (free >= 0) out.push({ card: c, to: free }); });
    return out;
  }
  const mustCall = (state, seat) => state.rufen && !spit(state) && !left(state, seat);
  const busy = (state, seat) => !state.passt[seat] && (canLay(state, seat) || holes(state, seat) > 0 || shifts(state, seat).length > 0 || mustCall(state, seat));
  /** Wer ist beim Spiel mit abwechselnden Zügen dran? Wer nicht kann, setzt von selbst aus. */
  const whose = (state) => (busy(state, state.dran) ? state.dran : busy(state, 1 - state.dran) ? 1 - state.dran : null);
  /** Was alle am Tisch sehen (und wer schon auf eine passende Karte lauert, statt erst zu suchen): wer dran ist und ob gar nichts mehr geht. Es steht im Zustand, denn ausrechnen kann es nur, wer beide Hände kennt. */
  function settle(state) { for (const s of [0, 1]) { const can = canLay(state, s); if (!can || !state.konnte[s]) state.lauert[s] = true; state.konnte[s] = can; } state.nichts = state.phase === 'play' && ![0, 1].some((s) => busy(state, s)); state.wer = live(state) || state.phase !== 'play' ? null : whose(state); }

  function options(state, seat) {
    const out = []; const key = (c) => String(state.hands[seat].findIndex((p) => last(p) === c) + 1);
    for (const c of tops(state, seat)) {
      const to = spots(state, c); if (!to.length) continue; const first = target(state, seat, c);
      out.push({ id: `leg:${c}`, card: c, zone: `m${first}`, key: key(c) });
      for (const j of to) if (j !== first) out.push({ id: `leg:${c}>m${j}`, card: c, zone: `m${j}`, drag: true });
    }
    for (const { card, to } of shifts(state, seat)) out.push({ id: `rueck:${card}`, card, zone: `h${seat}.${to}`, ...(spots(state, card).length ? { drag: true } : { key: key(card) }) });
    if (holes(state, seat)) out.push({ id: 'ziehen', zone: `z${seat}`, title: { de: 'Karte ziehen', en: 'Draw a card' }, key: ' ' });
    if (mustCall(state, seat)) out.push({ id: 'rufen', label: { de: 'Speed!', en: 'Speed!' }, tone: 'gold', big: true, key: ' ' });
    return out;
  }
  /** Auf welchen Stapel geht ein Tipp? Dorthin, wo danach die nächste eigene Karte passt. */
  function target(state, seat, c) {
    const to = spots(state, c); if (to.length < 2) return to[0]; const rest = tops(state, seat).filter((x) => x !== c);
    const good = (j) => { const other = state.mitte.map((m, i) => (i === j ? c : last(m))).filter(Boolean); return rest.filter((x) => other.some((t) => fits(state, x, t))).length; };
    return to.reduce((a, b) => (good(b) > good(a) ? b : a));
  }

  /* ---------------------------------------------------------------- */
  /* Geben                                                             */
  /* ---------------------------------------------------------------- */
  /** Spit: aus den eigenen Karten fünf Reihen mit 1 bis 5 Karten legen, der Rest wird aufgedeckt, wenn nichts mehr geht. */
  function layRows(state, seat, cards) { const rest = cards.slice(); state.hands[seat] = [1, 2, 3, 4, 5].map((n) => rest.splice(0, n)); state.zieh[seat] = rest; }

  function flip(state, ctx) {
    state.passt = [false, false]; state.serie = { seat: null, n: 0 }; state.neu += 1; let any = false;
    const own = spit(state) || (state.eigen && !state.reserve.some((r) => r.length));
    if (own) state.mitte.forEach((m, j) => { const c = state.zieh[j % 2].pop(); if (c) { m.push(c); any = true; } });
    if (!any && !spit(state)) {
      if (!state.reserve.some((r) => r.length)) {                       // Nachschub alle: Die Mitte wird gemischt und wieder verteilt
        const pool = kit.shuffle(state.mitte.flat(), ctx.rng); state.mitte = state.mitte.map(() => []); pool.forEach((c, i) => state.reserve[i % state.reserve.length].push(c)); ctx.emit({ type: 'sound', name: 'sweep' });
      }
      state.reserve.forEach((r, j) => { const c = r.pop(); if (c) { state.mitte[j].push(c); any = true; } });
    }
    ctx.emit({ type: 'flip' });
    if (spit(state) && !any) { endRows(state, null, ctx); return; }
    if (state.neu >= FLIPS) { state.grund = 'fest'; state.phase = 'ende'; }
  }
  function drawInto(state, seat, k) { const c = state.zieh[seat].pop(); if (c) state.hands[seat][k].push(c); }

  function win(state, seat, ctx) { state.sieger = seat; state.grund = 'leer'; state.phase = 'ende'; ctx.emit({ type: 'say', seat, sound: 'done', text: { de: 'Fertig!', en: 'Done!' } }); }

  /** Spit: Eine Auslage ist vorbei. Jetzt schnappt sich jeder einen Stapel aus der Mitte. */
  function endRows(state, seat, ctx) {
    if (state.kurz) { if (seat === null) { state.grund = 'fest'; state.phase = 'ende'; } else win(state, seat, ctx); return; }
    state.phase = 'klopf'; state.leer = seat; state.dran = seat ?? (inHand(state, 0) <= inHand(state, 1) ? 0 : 1); if (seat !== null) ctx.emit({ type: 'say', seat, sound: 'last', text: { de: 'Leer!', en: 'Out!' } });
  }
  function grab(state, seat, j, ctx) {
    const packs = [0, 1].map((s) => [...state.hands[s].flat(), ...state.zieh[s], ...state.mitte[s === seat ? j : 1 - j]]); ctx.emit({ type: 'say', seat, sound: 'knock', text: { de: 'Meiner!', en: 'Mine!' } });
    const empty = [seat, 1 - seat].find((s) => !packs[s].length); if (empty !== undefined) { state.mitte = [[], []]; state.hands = [[], []].map((_, s) => [packs[s], [], [], [], []]); state.zieh = [[], []]; win(state, empty, ctx); return; }
    if (state.lage >= DEALS) { state.hands = packs.map((p) => [p, [], [], [], []]); state.zieh = [[], []]; state.mitte = [[], []]; state.grund = 'lang'; state.phase = 'ende'; return; }
    state.lage += 1; state.mitte = [[], []]; state.neu = 0; packs.forEach((p, s) => layRows(state, s, kit.shuffle(p, ctx.rng))); ready(state); ctx.emit({ type: 'deal' });
  }
  function ready(state) { state.phase = live(state) ? 'bereit' : 'start'; state.bereit = [false, false]; state.zahl = live(state) ? 3 : 1; }

  function lay(state, seat, c, j, ctx) {
    const k = state.hands[seat].findIndex((p) => last(p) === c); state.hands[seat][k].pop(); state.mitte[j].push(c); state.neu = 0; state.taten[seat] += 1; state.passt = [false, false]; state.legte = seat; state.lauert[seat] = false; state.konnte[seat] = true;
    state.serie = state.serie.seat === seat ? { seat, n: state.serie.n + 1 } : { seat, n: 1 }; state.lauf[seat] = Math.max(state.lauf[seat], state.serie.n);
    if (!spit(state) && !state.selbst) drawInto(state, seat, k);
    if (spit(state) ? !inHand(state, seat) : !left(state, seat)) { if (spit(state)) endRows(state, seat, ctx); else if (!state.rufen) win(state, seat, ctx); else ctx.emit({ type: 'sound', name: 'last' }); } else if (!spit(state) && left(state, seat) === 1) ctx.emit({ type: 'say', seat, sound: 'last', text: { de: 'Letzte Karte!', en: 'Last card!' } });
    if (state.ablauf === 'wechsel' || (state.ablauf === 'kette' && !canLay(state, seat))) state.dran = 1 - seat; else state.dran = seat;
  }

  /* ---------------------------------------------------------------- */
  /* Ansicht                                                           */
  /* ---------------------------------------------------------------- */
  function prompt(state, seat) {
    if (state.phase === 'ende') return { de: 'Runde vorbei', en: 'Round over' };
    if (state.phase === 'bereit') return seat >= 0 && !state.bereit[seat] ? { de: 'Karten ansehen, dann „Los!“', en: 'Look at your cards, then “Go!”' } : { de: 'Gleich geht es los', en: 'About to start' };
    if (state.phase === 'start') return live(state) ? [{ de: 'Los!', en: 'Go!' }, { de: 'Eins', en: 'One' }, { de: 'Zwei', en: 'Two' }, { de: 'Drei', en: 'Three' }][state.zahl] : { de: 'Die ersten Karten kommen in die Mitte', en: 'The first cards go to the middle' };
    if (state.phase === 'klopf') return live(state) || state.dran === seat ? { de: 'Schnapp dir den kleineren Stapel!', en: 'Grab the smaller pile!' } : { de: `{s${state.dran}} nimmt einen Stapel`, en: `{s${state.dran}} takes a pile` };
    if (state.nichts) return { de: 'Nichts passt. Gleich kommen neue Karten', en: 'Nothing fits. New cards are coming' };
    if (seat < 0) return { de: 'Beide legen, so schnell sie können', en: 'Both play as fast as they can' };
    if (!live(state) && state.wer !== seat) return { de: `{s${1 - seat}} ist dran`, en: `{s${1 - seat}} is playing` };
    const mine = live(state) ? { de: '', en: '' } : { de: 'Du bist dran: ', en: 'Your turn: ' };
    if (mustCall(state, seat)) return { de: 'Alles weg! Ruf „Speed!“', en: 'All gone! Call “Speed!”' };
    if (canLay(state, seat)) return state.gleich ? { de: `${mine.de}Leg gleich, eins höher oder tiefer`, en: `${mine.en}Play equal, one up or one down` } : { de: `${mine.de}Leg eins höher oder tiefer`, en: `${mine.en}Play one up or one down` };
    if (holes(state, seat)) return { de: `${mine.de}Zieh vom Stapel nach`, en: `${mine.en}Draw from your pile` };
    if (shifts(state, seat).length) return { de: `${mine.de}Füll den freien Platz`, en: `${mine.en}Fill the free space` };
    return { de: 'Gerade passt nichts, pass auf', en: 'Nothing fits now, keep watching' };
  }

  /** Plätze: oben der Gegner, in der Mitte die Stapel, unten die eigenen Karten. Dasselbe Bild gilt im Breitformat, nur steht die Schrift dort rechts. */
  function places(state, me) {
    const n = state.hands[me].length; const cols = Math.max(5, Math.min(n, 6)); const opp = 1 - me; const four = state.mitte.length > 2; const big = four ? 1 : 1.25; const mid = cols / 2; const y = 0.85; const spitty = spit(state);
    const step = Math.min(1, (cols - 1) / Math.max(1, n - 1)); const hy = y + (four ? 2.05 : 1.3) + 0.78;
    return {
      cols, wide: cols + 2.4, dock: [cols + 0.25, 2.1], plates: Object.assign([null, null], { [opp]: { at: [0, 0.02], width: spitty ? cols - 3.05 : 2.55 } }),
      mitte: (j) => ({ at: [mid - big - 0.05 + (j % 2) * (big + 0.1), y + Math.floor(j / 2) * 1.02], size: big }),
      reserve: (j) => ({ at: [j % 2 ? mid + big + 0.2 : mid - big - 0.2 - 0.8, y + (four ? 0.1 : 0.2) + Math.floor(j / 2) * 1.02], size: 0.8 }),
      mine: (k) => ({ at: [(cols - 1 - step * (n - 1)) / 2 + k * step, hy] }),
      theirs: (k) => ({ at: [cols - 3 + k * 0.6, 0], size: 0.6 }), theirHand: { at: [2.6, 0, 'right'], size: 0.6 },
      zieh: (own) => (own ? { at: [cols - 0.8, hy - 0.84], size: 0.8 } : spitty ? { at: [0, 0.62], size: 0.6 } : { at: [cols - 0.6, 0], size: 0.6 }),
    };
  }

  /** Führt eine Aktion aus. */
  function act(state, seat, id, ctx) {
    if (id === 'los') { state.bereit[seat] = true; if (state.bereit.every(Boolean)) { state.phase = 'start'; state.zahl = 3; ctx.emit({ type: 'sound', name: 'bid' }); } return; }
    if (id === 'zaehlen') { state.zahl -= 1; if (state.zahl > 0) { ctx.emit({ type: 'sound', name: 'bid' }); return; } state.phase = 'play'; flip(state, ctx); return; }
    if (id === 'neu') { flip(state, ctx); return; }
    if (id === 'nichts') { state.passt[seat] = true; return; }
    if (id === 'genug') { state.dran = 1 - seat; state.serie = { seat: null, n: 0 }; return; }
    if (id === 'ziehen') { drawInto(state, seat, state.hands[seat].findIndex((p) => !p.length)); state.taten[seat] += 1; return; }
    if (id === 'rufen') { ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: 'Speed!', en: 'Speed!' } }); win(state, seat, ctx); return; }
    if (id.startsWith('klopf:')) { grab(state, seat, Number(id.slice(6)), ctx); return; }
    if (id.startsWith('rueck:')) { const c = id.slice(6); const { to } = shifts(state, seat).find((x) => x.card === c); const from = state.hands[seat].find((p) => last(p) === c); from.pop(); if (state.hands[seat][to].length) state.doppelt.push(c); state.hands[seat][to].push(c); state.taten[seat] += 1; return; }
    const [c, to] = id.slice(4).split('>m'); lay(state, seat, c, to === undefined ? target(state, seat, c) : Number(to), ctx);
  }

  return {
    fits, spots, tops, val, joker, target, busy, holes, inHand, left, last, canLay,

    setup(ctx) {
      const o = ctx.options; const isSpit = o.art === 'spit'; const piles = isSpit ? 2 : o.mitte;
      const deck = kit.shuffle(kit.buildDeck({ ...ctx.manifest.deck, jokers: o.joker }), ctx.rng);
      const state = {
        phase: 'bereit', nr: ctx.round, art: o.art, ablauf: o.ablauf, tempo: o.tempo, gleich: !!o.gleich, kreis: !!o.kreis, selbst: o.nachziehen === 'selbst', eigen: !isSpit && o.nachschub === 'eigen', rufen: !!o.rufen, zusammen: !!o.zusammen, kurz: isSpit && o.spitende === 'eins', wertung: o.wertung,
        hands: [[], []], zieh: [[], []], mitte: Array.from({ length: piles }, () => []), reserve: Array.from({ length: isSpit ? 0 : piles }, () => []),
        bereit: [false, false], zahl: 3, dran: 1 - ctx.dealer, passt: [false, false], neu: 0, lage: 1, taten: [0, 0], lauert: [true, true], konnte: [false, false], nichts: false, wer: null, doppelt: [], legte: null, serie: { seat: null, n: 0 }, lauf: [0, 0], leer: null, sieger: null, grund: null,
      };
      if (isSpit) { const half = deck.length / 2; layRows(state, 0, deck.slice(0, half)); layRows(state, 1, deck.slice(half)); } else {
        for (const s of [0, 1]) state.hands[s] = deck.splice(0, o.hand).map((c) => [c]);
        const each = state.eigen ? Math.floor((deck.length - piles) / 2) : Math.min(o.stapel, Math.floor((deck.length - piles * 2) / 2)); for (const s of [0, 1]) state.zieh[s] = deck.splice(0, each);
        deck.forEach((c, i) => state.reserve[i % piles].push(c));        // eine davon kommt gleich offen in die Mitte
      }
      ready(state); ctx.emit({ type: 'deal' }); return state;
    },

    turn(state) {
      if (state.phase === 'bereit') return [0, 1].filter((s) => !state.bereit[s]);
      if (state.phase === 'klopf') return live(state) ? [0, 1] : state.dran;
      if (state.phase !== 'play') return null;
      if (!live(state)) return state.wer; const who = [0, 1].filter((s) => busy(state, s)); return who.length ? who : null;
    },
    auto(state) {
      if (state.phase === 'start') return { id: 'zaehlen', delay: live(state) ? 520 : 600 };
      return state.nichts ? { id: 'neu', delay: 1000 } : null;
    },

    legal(state, seat) {
      if (state.phase === 'bereit') return state.bereit[seat] ? [] : [{ id: 'los', label: { de: 'Los!', en: 'Go!' }, tone: 'gold', big: true, key: ' ' }];
      if (state.phase === 'klopf') return live(state) || state.dran === seat ? [0, 1].map((j) => ({ id: `klopf:${j}`, zone: `m${j}`, big: true, title: { de: `Stapel mit ${state.mitte[j].length} Karten nehmen`, en: `Take the pile of ${state.mitte[j].length} cards` }, key: String(j + 1) })) : [];
      if (state.phase !== 'play' || state.passt[seat] || (!live(state) && state.wer !== seat)) return [];
      const out = options(state, seat);
      if (state.ablauf === 'kette' && state.serie.seat === seat && out.length) out.push({ id: 'genug', label: { de: 'Genug gelegt', en: 'That is enough' }, tone: 'muted', quiet: true });
      if (live(state)) out.push({ id: 'nichts', label: { de: 'Bei mir geht nichts', en: 'I cannot play' }, tone: 'muted', quiet: true, plain: true });
      return out;
    },

    live(state, seat, level) {
      if (!live(state) || state.phase === 'ende') return null; const f = TEMPO[state.tempo]; const l = level - 1;
      if (state.phase === 'bereit') return { key: 'bereit', wait: 900 };
      if (state.phase === 'klopf') return { key: `klopf${state.lage}`, wait: KLOPFEN[l] * f };
      if (mustCall(state, seat)) return { key: 'rufen', wait: ZIEHEN[l] * f * 1.3 };
      const lack = holes(state, seat); if (lack && (lack > 1 || !canLay(state, seat))) return { key: `zieh${state.zieh[seat].length}`, wait: ZIEHEN[l] * f };
      return { key: `leg${state.taten[seat]}`, wait: LEGEN[l] * f * (state.lauert[seat] ? 0.75 : 1), react: MERKEN[l] * f };
    },

    apply(state, seat, id, ctx) { act(state, seat, id, ctx); settle(state); },

    /** Spielhilfe „Foul“: Wer falsch legt, bekommt eine verdeckte Karte des anderen dazu. */
    foul(state, seat, ctx) { const from = state.zieh[1 - seat]; if (from.length < 2) return; state.zieh[seat].unshift(from.shift()); ctx.emit({ type: 'bonus', seat, sound: 'draw', text: '+1' }); settle(state); },

    explain(state, seat, id) {
      if (id.startsWith('klopf:')) return { de: 'je weniger Karten du nimmst, desto näher bist du am Ziel', en: 'the fewer cards you take, the closer you are to winning' };
      if (id.startsWith('rueck:')) return { de: 'so kommt die Karte darunter ins Spiel', en: 'that brings the card below into play' };
      if (!id.startsWith('leg:')) return null; const [c, to] = id.slice(4).split('>m'); const j = to === undefined ? target(state, seat, c) : Number(to);
      const next = tops(state, seat).find((x) => x !== c && fits(state, x, c)); if (next) return { de: `danach passt gleich ${kit.cardName(next).de}`, en: `then the ${kit.cardName(next).en} fits right away` };
      const top = last(state.mitte[j]); if (joker(top) || joker(c)) return { de: 'auf und mit einem Joker geht alles', en: 'anything goes with a joker' }; const d = val(c) - val(top); return d === 0 ? { de: 'gleiche Werte passen hier auch', en: 'equal ranks fit here too' } : Math.abs(d) === 12 ? { de: 'das Ass verbindet König und Zwei', en: 'the ace links king and two' } : d > 0 ? { de: 'sie ist genau eins höher', en: 'it is exactly one higher' } : { de: 'sie ist genau eins niedriger', en: 'it is exactly one lower' };
    },

    view(state, seat) {
      const me = Math.max(0, seat); const opp = 1 - me; const p = places(state, me); const zones = []; const isSpit = spit(state); const over = state.phase === 'ende'; const fixed = { fixed: true };
      const show = seat >= 0 || isSpit;
      state.mitte.forEach((m, j) => { const top = last(m); const by = state.legte === opp ? { by: opp } : {}; zones.push({ id: `m${j}`, kind: 'stack', home: true, ...fixed, ...p.mitte(j), empty: {}, label: { de: `Stapel ${j + 1} in der Mitte`, en: `Middle pile ${j + 1}` }, ...(isSpit || state.phase === 'klopf' ? { count: m.length } : {}), cards: top ? [kit.show(top, { from: isSpit || state.eigen ? `z${j % 2}` : `b${j}`, ...by })] : [] }); });
      if (!state.eigen || state.reserve.some((r) => r.length)) state.reserve.forEach((r, j) => zones.push({ id: `b${j}`, kind: 'stack', ...fixed, ...p.reserve(j), empty: {}, label: { de: 'Nachschub', en: 'Reserve' }, count: r.length, cards: r.length ? kit.hide(1, `b${j}`) : [] }));
      state.hands[me].forEach((pile, k) => zones.push({ id: `h${me}.${k}`, kind: 'stack', owner: me, level: k * 2, ...p.mine(k), empty: {}, label: isSpit ? { de: `Deine Reihe ${k + 1}`, en: `Your pile ${k + 1}` } : { de: 'Deine Hand', en: 'Your hand' }, ...(isSpit ? { count: pile.length } : {}), cards: !pile.length ? [] : show ? [...(isSpit && pile.length > 1 ? kit.hide(1, `u${me}${k}-`) : []), kit.show(last(pile), { from: isSpit ? `h${me}.${k}` : `z${me}` })] : kit.hide(1, `v${k}`) }));
      if (isSpit) state.hands[opp].forEach((pile, k) => zones.push({ id: `h${opp}.${k}`, kind: 'stack', owner: opp, ...fixed, ...p.theirs(k), empty: {}, label: { de: `{s${opp}}: Reihe ${k + 1}`, en: `{s${opp}}: pile ${k + 1}` }, count: pile.length, cards: pile.length ? [...(pile.length > 1 ? kit.hide(1, `u${opp}${k}-`) : []), kit.show(last(pile), { from: `h${opp}.${k}` })] : [] }));
      else zones.push({ id: `h${opp}`, kind: 'row', owner: opp, ...fixed, ...p.theirHand, label: { de: `{s${opp}}: Hand`, en: `{s${opp}}: hand` }, cards: over ? tops(state, opp).map((c) => kit.show(c)) : kit.hide(inHand(state, opp), 'g') });
      for (const s of [me, opp]) if (state.zieh[s].length || s === me) zones.push({ id: `z${s}`, kind: 'stack', owner: s, ...fixed, ...p.zieh(s === me), ...(s === me ? { empty: {} } : {}), label: s === me ? { de: 'Dein Stapel', en: 'Your pile' } : { de: `{s${s}}: Stapel`, en: `{s${s}}: pile` }, count: state.zieh[s].length, cards: state.zieh[s].length ? kit.hide(1, `z${s}`) : [] });
      const start = Math.max(isSpit ? 26 : 20, left(state, 0), left(state, 1)); const why = {};
      if (seat >= 0 && state.phase === 'play') for (const c of tops(state, seat)) if (!spots(state, c).length && !joker(c)) { const near = [val(c) - 1, val(c) + 1].map((v) => (v < 1 ? (state.kreis ? 13 : null) : v > 13 ? (state.kreis ? 1 : null) : v)).filter(Boolean).map((v) => kit.RANK_NAMES['?A23456789TJQK'[v]]); why[c] = { de: `Passt nur auf ${near.map((x) => x.de).join(' oder ')}`, en: `Only fits on ${near.map((x) => x.en.toLowerCase()).join(' or ')}` }; }
      return {
        phase: state.phase, board: { cols: p.cols, wide: p.wide, dock: p.dock, plates: p.plates, why }, dealer: null, prompt: prompt(state, seat), ...(state.phase === 'play' && live(state) ? { plain: { de: 'Leg, was passt', en: 'Play what fits' } } : {}),
        ...(state.nr === 1 && state.lage === 1 && state.phase === 'bereit' && seat >= 0 && !state.bereit[seat] ? { tip: isSpit ? { de: 'Leg deine offenen Karten in die Mitte, immer eins höher oder niedriger. Ein Tipp genügt.', en: 'Play your face-up cards to the middle, always one higher or lower. One tap is enough.' } : { de: 'Eine Karte passt, wenn sie eins höher oder niedriger ist als eine in der Mitte. Ein Tipp genügt.', en: 'A card fits if it is one higher or lower than one in the middle. One tap is enough.' } } : {}),
        seats: [0, 1].map((s) => ({ cards: inHand(state, s), badges: s === me ? [] : [{ text: state.phase === 'bereit' && state.bereit[s] ? { de: 'bereit', en: 'ready' } : { de: `${left(state, s)} ${left(state, s) === 1 ? 'Karte' : 'Karten'}`, en: `${left(state, s)} ${left(state, s) === 1 ? 'card' : 'cards'}` }, tone: 'muted' }] })),
        zones, meters: [me, opp].map((s) => ({ label: `{s${s}}`, seat: s, value: left(state, s), max: start })),
      };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const rest0 = [0, 1].map((s) => (state.kurz ? inHand(state, s) : left(state, s))); const w = state.grund === 'leer' ? state.sieger : rest0[0] === rest0[1] ? null : rest0[0] < rest0[1] ? 0 : 1; const more = w === null ? 0 : rest0[1 - w] - rest0[w];
      const cards = (n) => (n ? { de: `${n} ${n === 1 ? 'Karte' : 'Karten'}`, en: `${n} ${n === 1 ? 'card' : 'cards'}` } : { de: 'keine', en: 'none' }); const prize = w === null ? 0 : state.wertung === 'rest' ? Math.max(1, more) : 1;
      const feats = [0, 1].map((s) => [...(state.lauf[s] >= 4 ? ['vier'] : []), ...(state.lauf[s] >= 8 ? ['acht'] : []), ...(state.grund === 'leer' && s === w && rest0[1 - s] <= 2 ? ['knapp'] : []), ...(state.grund === 'leer' && s === w && rest0[1 - s] >= 10 ? ['ueberrannt'] : [])]);
      return {
        points: [0, 1].map((s) => (s === w ? prize : 0)), winners: w === null ? [0, 1] : [w], ...(feats.some((f) => f.length) ? { feats } : {}),
        title: state.grund === 'leer' ? { de: `Alle Karten weg: {s${w}}`, en: `Out of cards: {s${w}}` } : w === null ? { de: 'Unentschieden, gleich viele Karten', en: 'A draw, equal numbers of cards' } : { de: `Festgefahren, am wenigsten Karten: {s${w}}`, en: `Stuck, fewest cards: {s${w}}` },
        lines: [0, 1].map((s) => ({ label: { de: `{s${s}}: übrig`, en: `{s${s}}: left` }, value: cards(rest0[s]) })), ...(w === null ? {} : { total: String(prize), totalSeat: w }),
      };
    },

    /** Unbekannt sind verdeckte Karten: fremde Hand, Ziehstapel, Nachschub und bei Spit alles unter den offenen Reihen. Nach dem ersten Auslegen kennt man bei Spit die Karten beider Seiten. */
    determinize(state, seat, rng) {
      const s = clone(state); if (s.phase === 'ende') return s;
      const mix = (lists) => { const pool = kit.shuffle(lists.flatMap((l) => l.list.slice(l.from, l.to)), rng); for (const l of lists) for (let i = l.from; i < l.to; i++) l.list[i] = pool.pop(); }; const whole = (list) => ({ list, from: 0, to: list.length });
      if (!spit(s)) { mix([...[0, 1].filter((x) => x !== seat).flatMap((x) => s.hands[x].map(whole)), ...s.zieh.map(whole), ...s.reserve.map(whole)]); return s; }
      const side = (x) => [...s.hands[x].map((p) => ({ list: p, from: 0, to: Math.max(0, p.length - 1) })), whole(s.zieh[x])]; if (s.lage > 1) { mix(side(0)); mix(side(1)); } else mix([...side(0), ...side(1)]); return s;
    },
  };
};
