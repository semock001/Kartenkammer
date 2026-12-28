/*
 * Katz und Maus (Spite and Malice): Wer zuerst seinen Vorrat los ist, gewinnt.
 *
 * Zustand:
 *   vorrat[s]      Stapel jedes Sitzes, die oberste Karte ist die letzte im Feld
 *   ablage[s][k]   eigene Ablagen, alle Karten offen
 *   mitte[k]       gemeinsame Stapel. Sie wachsen immer um eins, die Höhe ist also zugleich der oberste Wert
 *   voll           Nummer eines eben fertigen Stapels, der gleich wieder eingemischt wird
 *
 * Aktionen heißen „Karte>Ziel“, z. B. „C5.0>m1“ (Mitte) oder „C5.0>a0.2“ (Ablage 2 von Sitz 0).
 * Woher eine Karte kommt, ergibt sich aus der Karte selbst.
 */
export default (kit) => {
  const { rank, clone, sum } = kit;
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const RANK = Object.fromEntries(Object.entries(VALUE).map(([r, v]) => [v, r]));
  const last = (list) => list[list.length - 1];
  const MAX = 240;                                  // Notbremse: nach so vielen Zügen gewinnt, wer am weitesten ist
  const SHOWN = 6;                                  // so viele Karten einer Ablage liegen sichtbar übereinander

  const isWild = (state, c) => c[0] === 'X' || (state.koenige && rank(c) === 'K');
  const val = (c) => VALUE[rank(c)];
  const cards = (n) => (n === 1 ? { de: '1 Karte', en: '1 card' } : n ? { de: `${n} Karten`, en: `${n} cards` } : { de: 'leer', en: 'empty' });
  const name = (v) => kit.RANK_NAMES[RANK[v]];

  /* ---------------------------------------------------------------- */
  /* Was geht?                                                         */
  /* ---------------------------------------------------------------- */
  const fits = (state, c, k) => { const n = state.mitte[k].length; return isWild(state, c) ? !(state.ohneAss && n === 0) : val(c) === n + 1; };
  /** Stapel in der Mitte, auf die die Karte darf. Gleiche Stapel zählen nur einmal, den Rest nennt twin. */
  function aims(state, c) {
    const seen = new Set(); const out = []; const twin = [];
    for (let k = 0; k < state.mitte.length; k++) if (fits(state, c, k)) { const n = state.mitte[k].length; if (seen.has(n)) twin.push(k); else { seen.add(n); out.push(k); } }
    return { out, twin };
  }
  const mates = (state, seat) => (state.hilfe === 'nichts' || !state.teams ? [] : state.hands.map((_, s) => s).filter((s) => s !== seat && state.teams[s] === state.teams[seat]));
  /** Alle offenen Karten, die der Sitz in die Mitte legen darf: Vorrat zuerst, dann Hand, Ablagen, Partner. */
  function sources(state, seat) {
    const out = []; const tops = (s) => state.ablage[s].forEach((p) => { if (p.length) out.push(last(p)); });
    if (state.vorrat[seat].length) out.push(last(state.vorrat[seat]));
    out.push(...state.hands[seat]); tops(seat);
    for (const s of mates(state, seat)) { if (state.vorrat[s].length) out.push(last(state.vorrat[s])); if (state.hilfe === 'alles') tops(s); }
    return out;
  }
  const playable = (state, seat) => sources(state, seat).filter((c) => aims(state, c).out.length);
  /** Hausregel: Asse (und Zweien) müssen in die Mitte, bevor der Zug endet. */
  const forced = (state, seat) => (state.pflicht ? playable(state, seat).filter((c) => !isWild(state, c) && val(c) <= state.pflicht) : []);

  /** Ablagen für eine Handkarte, die beste zuerst. */
  function drops(state, seat, c) {
    const piles = state.ablage[seat]; const wild = isWild(state, c); const free = state.ohneWild && state.hands[seat].some((x) => !isWild(state, x)) ? state.hands[seat].filter((x) => !isWild(state, x)) : state.hands[seat]; if (!free.includes(c)) return [];
    let ok = piles.map((_, k) => k);
    if (state.folge) {
      const may = (x, p) => !p.length || isWild(state, x) || isWild(state, last(p)) || val(x) === val(last(p)) || val(x) === val(last(p)) - 1;
      const mine = ok.filter((k) => may(c, piles[k])); if (mine.length) ok = mine; else if (free.some((x) => piles.some((p) => may(x, p)))) return [];   // eine andere Handkarte passt, also muss es die sein
    }
    const rate = (k) => { const p = piles[k]; if (!p.length) return 3; const t = last(p); if (wild) return 20 - p.length; if (isWild(state, t)) return 60; const d = val(t) - val(c); return d === 0 ? 1 : d === 1 ? 0 : d > 1 ? 4 + d : 20 + p.length - d; };
    return ok.sort((a, b) => rate(a) - rate(b) || a - b);
  }

  /* ---------------------------------------------------------------- */
  /* Spielschritte                                                     */
  /* ---------------------------------------------------------------- */
  const order = (state, c) => (isWild(state, c) ? 50 : val(c));
  function draw(state, seat) {
    const hand = state.hands[seat]; while (hand.length < state.handkarten && state.stapel.length) hand.push(state.stapel.pop());
    hand.sort((a, b) => order(state, a) - order(state, b) || (a < b ? -1 : 1));
  }
  function begin(state, seat) { state.turn = seat; state.zug += 1; state.ausVorrat = 0; draw(state, seat); }
  const stuck = (state) => !state.hands[state.turn].length && !playable(state, state.turn).length;
  function next(state) { begin(state, (state.turn + 1) % state.hands.length); }

  function take(state, c) {
    for (const h of state.hands) { const i = h.indexOf(c); if (i >= 0) { h.splice(i, 1); return 'hand'; } }
    for (let s = 0; s < state.vorrat.length; s++) if (last(state.vorrat[s]) === c) { state.vorrat[s].pop(); return s; }
    for (const p of state.ablage.flat()) if (last(p) === c) { p.pop(); return 'ablage'; }
    return null;
  }
  const done = (state, s) => { const team = state.teams ? state.hands.map((_, i) => i).filter((i) => state.teams[i] === state.teams[s]) : [s]; return state.beide ? team.every((i) => !state.vorrat[i].length) : team.some((i) => !state.vorrat[i].length); };

  function play(state, seat, c, k, ctx) {
    const from = take(state, c); state.mitte[k].push(c); state.pause = 0; state.legte = seat; if (from === 'hand' && !state.hands[seat].length) state.leer = (state.leer || 0) | 1 << seat;
    if (typeof from === 'number') {
      state.ausVorrat += 1; state.lauf[seat] = Math.max(state.lauf[seat], state.ausVorrat); const left = state.vorrat[from].length;
      if (!left) ctx.emit({ type: 'say', seat: from, sound: 'done', text: { de: 'Vorrat leer!', en: 'Pile empty!' } }); else if (left === 1) ctx.emit({ type: 'say', seat: from, sound: 'last', text: { de: 'Letzte Karte!', en: 'Last card!' } }); else if (left === 5) ctx.emit({ type: 'say', seat: from, text: { de: 'Nur noch fünf!', en: 'Only five left!' } });
      if (done(state, from)) { state.phase = 'ende'; state.grund = 'leer'; state.sieger = from; return; }
    }
    if (state.mitte[k].length === state.hoch) { state.voll = k; state.fertige[seat] += 1; return; }
    refill(state, seat);
  }
  /** Alle Handkarten gelegt: Je nach Regel gibt es sofort neue. */
  function refill(state, seat) { if (!state.hands[seat].length && state.weiter) draw(state, seat); }

  function setTurnOver(state, ctx) {
    if (state.zug >= MAX) { block(state); return; }
    next(state); if (state.pause < state.hands.length) return;
    // Niemand kann mehr etwas tun: Die Mitte kommt zurück in den Stapel. Hilft auch das nicht, ist Schluss.
    const old = state.mitte.flat(); if (!old.length) { block(state); return; }
    state.mitte = state.mitte.map(() => []); state.stapel = kit.shuffle([...state.stapel, ...old], ctx.rng); state.pause = 0; ctx.emit({ type: 'sound', name: 'sweep' }); draw(state, state.turn);
  }
  function block(state) { state.phase = 'ende'; state.grund = 'fest'; state.sieger = null; }

  /* ---------------------------------------------------------------- */
  /* Ansicht                                                           */
  /* ---------------------------------------------------------------- */
  /** Wo liegt was? Hochkant untereinander, im Breitformat links die eigenen Stapel und rechts Mitte und Hand. */
  function places(state, me) {
    const n = state.hands.length; const m = state.ablage[0].length; const cols = Math.max(5, m + 1); const opp = Array.from({ length: n - 1 }, (_, i) => (me + 1 + i) % n); const seat = {}; const plates = state.hands.map(() => null);
    const pile = (s, x, y, size, deep, wx, wy, wsize, wdeep) => { seat[s] = { v: { at: [x, y], wide: [wx, wy], size, wideSize: wsize }, a: (k) => ({ at: [x + (k + 1) * size, y], wide: [wx + (k + 1) * wsize, wy], size, wideSize: wsize, deep, wideDeep: wdeep }) }; };
    const right = cols + 0.5; let y; let wy;
    if (n === 2) { plates[opp[0]] = { at: [0, 0.12], width: cols - (m + 1) * 0.68 - 0.05, wide: [right, 0], wideWidth: 3 }; pile(opp[0], cols - (m + 1) * 0.68, 0, 0.68, 1.6, 0, 0, 0.9, 1.65); y = 1.14; wy = 1.55; } else {
      const side = n === 4 ? [opp[0], opp[2]] : opp; const s = Math.min(0.5, (cols / 2 - 0.1) / (m + 1));
      side.forEach((o, i) => { plates[o] = { at: [i * cols / 2, 0], width: cols / 2 - 0.05, wide: [i * cols / 2, 0], wideWidth: cols / 2 - 0.05 }; pile(o, i * cols / 2, 0.47, s, 1.6, i * cols / 2, 0.55, s, 1.6); }); y = 1.4; wy = 1.4;
      if (n === 4) { const p = opp[1]; plates[p] = { at: [0, 1.5], width: 1.9, wide: [0, 1.5], wideWidth: 1.9 }; const q = Math.min(0.6, (cols - 1.95) / (m + 1)); pile(p, cols - (m + 1) * q, 1.37, q, 1.5, cols - (m + 1) * q, 1.4, q, 1.5); y = 2.35; wy = 2.4; }
    }
    const many = state.mitte.length > 4; const cs = many ? 0.72 : 1; const per = many ? Math.ceil(state.mitte.length / 2) : state.mitte.length; const room = many ? 1.55 : 1.05;
    const wcs = 1; const wy0 = n === 2 ? 0.55 : 0;
    const mid = (k) => ({ at: [cols - per * cs + (k % per) * cs - (many || state.mitte.length > 3 ? 0 : 0.5), y + Math.floor(k / per) * cs], wide: [right + 1.1 + (k % per) * wcs * (per > 4 ? 0.8 : 1), wy0 + Math.floor(k / per) * wcs * 0.95], size: cs, wideSize: many ? 0.85 : 1 });
    const mine = n === 2 ? 1.95 : 1.75; pile(me, 0, y + room, 1, mine, 0, wy, 1, 1.75);
    const hy = y + room + mine - 0.05; const why = wy0 + (many ? 1.9 : 1.1); const hand = (i, len) => { const step = Math.min(1, (cols - 1) / Math.max(1, len - 1)); return { at: [(cols - 1 - step * (len - 1)) / 2 + i * step, hy], wide: [right + (cols - 1 - step * (len - 1)) / 2 + i * step, why] }; };
    return { cols, wide: right + cols, seat, plates, mid, hand, stock: { at: [0, y + (many ? 0.25 : 0)], wide: [right, wy0] }, dock: [right, cols] };
  }

  function prompt(state, seat) {
    if (state.phase === 'ende') return { de: 'Runde vorbei', en: 'Round over' };
    if (state.voll !== null) return { de: 'Ein Stapel ist voll und wird eingemischt', en: 'A pile is complete and gets shuffled in' };
    if (state.turn !== seat) return { de: `{s${state.turn}} ist dran`, en: `{s${state.turn}} is playing` };
    if (stuck(state)) return { de: 'Du hast keine Karte mehr und setzt aus', en: 'You have no card left and sit out' };
    if (forced(state, seat).length) return state.pflicht > 1 ? { de: 'Du bist dran: Ass und Zwei müssen in die Mitte', en: 'Your turn: aces and twos must go to the middle' } : { de: 'Du bist dran: Das Ass muss in die Mitte', en: 'Your turn: the ace must go to the middle' };
    if (!playable(state, seat).length) return { de: 'Du bist dran: Leg eine Handkarte ab', en: 'Your turn: discard a card from your hand' };
    return { de: 'Du bist dran: anlegen oder ablegen', en: 'Your turn: build or discard' };
  }

  function why(state, seat) {
    const out = {}; const need = (c) => { const v = val(c); return v === 1 ? { de: 'In der Mitte ist kein Platz für ein Ass', en: 'There is no room for an ace in the middle' } : { de: `Dafür muss in der Mitte ${v === 2 ? 'ein Ass' : `eine ${name(v - 1).de}`.replace('eine Bube', 'ein Bube').replace('eine König', 'ein König')} liegen`, en: `That needs ${v === 2 || v === 9 ? 'an' : 'a'} ${name(v - 1).en.toLowerCase()} in the middle` }; };
    if (state.turn !== seat || state.phase === 'ende') return out; const tops = [last(state.vorrat[seat]), ...state.ablage[seat].map(last)].filter(Boolean);
    for (const c of tops) if (!aims(state, c).out.length) out[c] = isWild(state, c) ? { de: 'Ein Joker darf hier kein Ass sein', en: 'A wild card may not be an ace here' } : need(c);
    const must = forced(state, seat); for (const c of state.hands[seat]) if (!aims(state, c).out.length) out[c] = must.length ? { de: `Erst ${val(must[0]) === 1 ? 'das Ass' : 'die Zwei'} in die Mitte legen`, en: `Play the ${val(must[0]) === 1 ? 'ace' : 'two'} to the middle first` } : isWild(state, c) ? { de: 'Joker darfst du hier nicht ablegen', en: 'You may not discard wild cards here' } : { de: 'Diese Karte passt auf keine deiner Ablagen', en: 'This card fits none of your discard piles' };
    for (const p of state.ablage[seat]) for (const c of p.slice(0, -1)) out[c] = { de: 'Nur die oberste Karte einer Ablage ist frei', en: 'Only the top card of a discard pile is free' };
    return out;
  }

  return {
    isWild, val, aims, fits, drops, sources, playable, forced, mates, last, take,

    setup(ctx) {
      const o = ctx.options; const n = ctx.players; const decks = Math.max(2, n);
      const deck = kit.shuffle(kit.buildDeck({ ...ctx.manifest.deck, copies: decks, jokers: o.joker }), ctx.rng);
      const hands = Array.from({ length: n }, () => deck.splice(0, o.hand)); const vorrat = hands.map(() => deck.splice(0, o.vorrat));
      const paare = !!ctx.teams;
      const state = {
        phase: 'play', turn: 0, zug: 0, handkarten: o.hand, groesse: o.vorrat, koenige: !!o.koenige, hoch: o.koenige ? 12 : 13, folge: o.ablegen === 'folge', ohneWild: !!o.jokerablage, ohneAss: !!o.jokerass, pflicht: o.pflicht, weiter: !!o.weiter, ohneAblage: !!o.ohneablage,
        wertung: o.wertung, teams: ctx.teams || null, hilfe: paare ? o.hilfe : 'nichts', beide: paare && o.sieg === 'beide', hands, vorrat, ablage: hands.map(() => Array.from({ length: o.ablagen }, () => [])), mitte: Array.from({ length: o.haufen }, () => []), stapel: deck,
        voll: null, pause: 0, ausVorrat: 0, legte: null, lauf: hands.map(() => 0), fertige: hands.map(() => 0), grund: null, sieger: null,
      };
      let first = (ctx.dealer + 1) % n;
      if (o.beginn === 'hoch') { const high = (s) => { const c = last(vorrat[s]); return isWild(state, c) ? 0 : val(c); }; for (let k = 0; k < n; k++) { const s = (ctx.dealer + 1 + k) % n; if (high(s) > high(first)) first = s; } }
      for (const s of hands.keys()) draw(state, s);
      begin(state, first); ctx.emit({ type: 'deal' }); return state;
    },

    turn: (state) => (state.phase === 'ende' || state.voll !== null || stuck(state) ? null : state.turn),
    auto(state) {
      if (state.phase === 'ende') return null; if (state.voll !== null) return { id: 'einmischen', delay: 800 };
      return stuck(state) ? { id: 'aussetzen', delay: 900 } : null;
    },

    legal(state, seat) {
      if (state.phase === 'ende' || state.voll !== null || state.turn !== seat || stuck(state)) return [];
      const out = []; const hand = new Set(state.hands[seat]); const must = forced(state, seat).length > 0;
      for (const c of sources(state, seat)) {
        const { out: to, twin } = aims(state, c); const wild = isWild(state, c); const goal = state.vorrat[seat].length ? val(last(state.vorrat[seat])) : 0;
        to.sort((a, b) => { const need = (k) => { const h = state.mitte[k].length; return h + 1 < goal ? goal - h : 30 - h; }; return need(a) - need(b); });   // ein Joker hilft am meisten dort, wo der Vorrat bald passt
        for (const k of to) out.push({ id: `${c}>m${k}`, card: c, zone: `m${k}`, ...(wild ? { choose: true } : {}) });
        for (const k of twin) out.push({ id: `${c}>m${k}`, card: c, zone: `m${k}`, drag: true });
        if (hand.has(c) && !must) for (const k of drops(state, seat, c)) out.push({ id: `${c}>a${seat}.${k}`, card: c, zone: `a${seat}.${k}`, ...(to.length && !wild ? { drag: true } : { choose: true }) });
      }
      if ((state.ohneAblage && !must) || (!state.hands[seat].length && !must)) out.push({ id: 'ende', label: { de: 'Zug beenden', en: 'End turn' }, tone: 'muted' });
      return out;
    },

    apply(state, seat, id, ctx) {
      if (id === 'einmischen') {
        const k = state.voll; state.voll = null; const s = state.turn; state.stapel = kit.shuffle([...state.stapel, ...state.mitte[k]], ctx.rng); state.mitte[k] = [];
        ctx.emit({ type: 'bonus', seat: s, sound: 'sweep', text: { de: 'Stapel voll', en: 'Pile complete' } }); refill(state, s); return;
      }
      if (id === 'aussetzen') { state.pause += 1; setTurnOver(state, ctx); return; }
      if (id === 'ende') { setTurnOver(state, ctx); return; }
      const [c, to] = id.split('>');
      if (to[0] === 'm') { play(state, seat, c, Number(to.slice(1)), ctx); return; }
      take(state, c); state.ablage[seat][Number(to.split('.')[1])].push(c); state.pause = 0; setTurnOver(state, ctx);
    },

    explain(state, seat, id) {
      if (id === 'ende') return { de: 'gerade hilft dir nichts mehr', en: 'nothing else helps you right now' };
      const [c, to] = id.split('>'); const goal = last(state.vorrat[seat]);
      if (to[0] === 'm') {
        if (c === goal) return { de: 'jede Karte vom Vorrat bringt dich dem Sieg näher', en: 'every card off your pile brings you closer to winning' };
        const h = state.mitte[Number(to.slice(1))].length + 1; if (goal && !isWild(state, goal) && h < val(goal)) return h + 1 === val(goal) ? { de: 'danach passt dein Vorrat', en: 'then your pile card fits' } : { de: 'das bringt den Stapel näher an deine Vorratskarte', en: 'that moves the pile closer to your pay-off card' };
        return state.hands[seat].includes(c) ? { de: 'eine leere Hand bringt dir neue Karten', en: 'an empty hand gets you new cards' } : { de: 'das macht deine Ablage frei', en: 'that clears your discard pile' };
      }
      const p = state.ablage[seat][Number(to.split('.')[1])]; if (!p.length) return { de: 'eine freie Ablage verdeckt nichts', en: 'an empty discard pile covers nothing' };
      if (isWild(state, c) || isWild(state, last(p))) return { de: 'mehr geht gerade nicht', en: 'nothing better is available' };
      const d = val(last(p)) - val(c); return d === 0 ? { de: 'gleiche Karten gehören zusammen', en: 'equal cards belong together' } : d === 1 ? { de: 'absteigend abgelegt kannst du sie später nacheinander anlegen', en: 'stacked downwards, you can play them one after another later' } : { de: 'darunter liegt nichts, was du bald brauchst', en: 'nothing you need soon lies underneath' };
    },

    view(state, seat) {
      const me = Math.max(0, seat); const over = state.phase === 'ende'; const p = places(state, me); const zones = [];
      state.hands.forEach((hand, s) => {
        const pl = p.seat[s]; const own = s === me; const who = own ? { de: 'Dein', en: 'Your' } : { de: `{s${s}}:`, en: `{s${s}}:` }; const v = state.vorrat[s];
        zones.push({ id: `v${s}`, kind: 'stack', owner: s, ...pl.v, empty: { text: '✓' }, label: { de: `${who.de} Vorrat`, en: `${who.en} pay-off pile` }, count: v.length, cards: v.length ? [kit.show(last(v), { from: `v${s}` })] : [] });
        state.ablage[s].forEach((a, k) => zones.push({ id: `a${s}.${k}`, kind: 'column', owner: s, ...pl.a(k), empty: {}, label: { de: `${who.de} Ablage ${k + 1}`, en: `${who.en} discard pile ${k + 1}` }, cards: a.slice(-SHOWN).map((c) => kit.show(c, own ? {} : { by: s })) }));
      });
      state.mitte.forEach((m, k) => { const top = last(m); const by = state.legte !== null && state.legte !== me ? { by: state.legte } : {}; zones.push({ id: `m${k}`, kind: 'stack', home: true, fixed: true, ...p.mid(k), empty: { text: 'A' }, label: { de: `Stapel ${k + 1} in der Mitte`, en: `Middle pile ${k + 1}` }, cards: top ? [kit.show(top, { ...by, ...(isWild(state, top) ? { mark: { rank: RANK[m.length] } } : {}) })] : [] }); });
      zones.push({ id: 'stapel', kind: 'stack', fixed: true, ...p.stock, empty: {}, label: { de: 'Nachziehstapel', en: 'Stock' }, count: state.stapel.length, cards: state.stapel.length ? kit.hide(1, 'st') : [] });
      if (seat >= 0) state.hands[seat].forEach((c, i) => zones.push({ id: `h:${c}`, kind: 'stack', owner: seat, level: 10 + i, ...p.hand(i, state.hands[seat].length), label: { de: 'Deine Hand', en: 'Your hand' }, cards: [kit.show(c, { from: 'stapel' })] }));
      const goal = seat >= 0 ? last(state.vorrat[seat]) : null; const early = state.zug <= 2 * state.hands.length;
      let tip = null; if (seat >= 0 && !over && state.turn === seat && state.voll === null) {
        const play0 = playable(state, seat);
        if (goal && play0.includes(goal)) tip = { de: 'Dein Vorrat passt in die Mitte. Tipp ihn an.', en: 'Your pay-off card fits in the middle. Tap it.' };
        else if (early && play0.length) tip = { de: 'Ein Tipp legt eine passende Karte in die Mitte. Willst du sie lieber ablegen, zieh sie auf deine Ablage.', en: 'A tap plays a fitting card to the middle. To discard it instead, drag it to one of your piles.' };
        else if (early) tip = { de: 'Tipp eine Handkarte an und dann eine Ablage. Damit endet dein Zug. Am besten auf eine gleiche oder um eins höhere Karte.', en: 'Tap a hand card, then a discard pile. That ends your turn. Best on an equal card or one that is one higher.' };
      }
      return {
        phase: state.phase, board: { cols: p.cols, wide: p.wide, dock: p.dock, source: 'stapel', plates: p.plates, why: seat >= 0 ? why(state, seat) : {} }, dealer: null, prompt: prompt(state, seat), ...(tip ? { tip } : {}),
        seats: state.hands.map((h, s) => ({ cards: h.length, badges: s === me ? [] : [{ text: h.length ? cards(h.length) : { de: '0 Karten', en: '0 cards' }, tone: 'muted' }] })),
        zones, ...(state.hands.length > 2 ? {} : { meters: state.hands.map((_, s) => ({ label: `{s${s}}`, seat: s, value: state.vorrat[s].length, max: state.groesse })) }),
      };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const n = state.hands.length; const all = state.hands.map((_, s) => s); const team = (s) => (state.teams ? state.teams[s] : s); const left = all.map((s) => state.vorrat[s].length); const total = (t) => sum(all.filter((s) => team(s) === t), (s) => left[s]);
      const least = Math.min(...all.map((s) => total(team(s)))); const winners = state.grund === 'leer' ? all.filter((s) => team(s) === team(state.sieger)) : all.filter((s) => total(team(s)) === least); const tie = new Set(winners.map(team)).size > 1;
      const others = all.filter((s) => !winners.includes(s)); const rest = sum(others, (s) => left[s]) - (state.grund === 'fest' ? least * (others.length / Math.max(1, winners.length)) : 0); const bonus = state.grund === 'leer' ? 5 : 0;
      const prize = tie ? 0 : state.wertung === 'sieg' ? 1 : Math.round(rest) + bonus; const lines = all.map((s) => ({ label: { de: `{s${s}}: im Vorrat`, en: `{s${s}}: pay-off pile` }, value: cards(left[s]) }));
      if (!tie && state.wertung === 'rest') { lines.push({ label: state.grund === 'leer' ? { de: 'Übrige Karten der Gegner', en: 'Cards left with opponents' } : { de: 'Vorsprung', en: 'Lead' }, value: `+${Math.round(rest)}` }); if (bonus) lines.push({ label: { de: 'Für den Sieg', en: 'For winning' }, value: `+${bonus}` }); }
      const who = (lang) => winners.map((s) => `{s${s}}`).join(lang === 'de' ? ' und ' : ' and ');
      const title = state.grund === 'leer' ? (state.beide || (state.teams && winners.length > 1) ? { de: `Vorräte leer: ${who('de')}`, en: `Piles empty: ${who('en')}` } : { de: `Vorrat leer: {s${state.sieger}}`, en: `Pile empty: {s${state.sieger}}` }) : tie ? { de: 'Festgefahren, unentschieden', en: 'Stuck, a draw' } : { de: `Festgefahren, am weitesten: ${who('de')}`, en: `Stuck, furthest ahead: ${who('en')}` };
      const feats = all.map((s) => [...(state.fertige[s] > 3 ? ['stapel'] : []), ...(state.lauf[s] >= 3 ? ['drei'] : []), ...(state.lauf[s] >= 5 ? ['fuenf'] : []), ...(state.leer >> s & 1 ? ['handarbeit'] : []), ...(state.grund === 'leer' && winners.includes(s) && others.some((x) => left[x] * 2 > state.groesse) && n > 1 ? ['abgehaengt'] : [])]);
      return {
        points: all.map((s) => (winners.includes(s) ? prize : 0)), winners, title, lines, ...(tie ? {} : { total: String(prize), totalSeat: winners[0] }),
        ...(feats.some((f) => f.length) ? { feats } : {}),
      };
    },

    /** Unbekannt sind fremde Hände, der Nachziehstapel und alles unter der obersten Vorratskarte, auch beim eigenen Vorrat. */
    determinize(state, seat, rng) {
      const s = clone(state); const hands = s.hands.filter((_, i) => i !== seat); const under = s.vorrat.map((v) => v.splice(0, Math.max(0, v.length - 1)));
      const mixed = kit.shuffle([...hands.flat(), ...under.flat(), ...s.stapel], rng); for (const h of hands) h.splice(0, h.length, ...mixed.splice(0, h.length)); s.vorrat = s.vorrat.map((v, i) => [...mixed.splice(0, under[i].length), ...v]); s.stapel = mixed;
      s.hands.forEach((h, i) => { if (i !== seat) h.sort((a, b) => order(s, a) - order(s, b) || (a < b ? -1 : 1)); }); return s;
    },
  };
};
