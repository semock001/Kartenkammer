/*
 * Pyramide. Ein Spieler nimmt immer zwei freie Karten weg, die zusammen 13 ergeben.
 *
 * Zustand: pyr[0..27] = Karte oder null, Reihe für Reihe von der Spitze an. talon = alle
 * Karten aus Stapel und offenem Stapel, die ersten pos davon liegen offen (wie bei Solitär).
 * unseen = so viele Karten hinten im Stapel hat noch niemand gesehen. gone = weggenommene Karten. Orte: 'p5' Platz in der Pyramide, 'w' oberste offene Karte.
 */
export default (kit) => {
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const val = (id) => VALUE[id[1]];
  const ROW = []; for (let r = 0; r < 7; r++) for (let i = 0; i <= r; i++) ROW.push(r);
  const col = (k) => k - (ROW[k] * (ROW[k] + 1)) / 2;
  /** Die beiden Karten, die auf Platz k liegen (untere Reihe: keine). */
  const COVER = ROW.map((r, k) => (r < 6 ? [k + r + 1, k + r + 2] : []));
  /** Alles, was direkt oder über andere auf Platz k liegt, als Bitmaske. */
  const ABOVE = Array(28).fill(0); for (let k = 27; k >= 0; k--) for (const c of COVER[k]) ABOVE[k] |= (1 << c) | ABOVE[c];

  const free = (state, k) => state.pyr[k] !== null && COVER[k].every((c) => state.pyr[c] === null);
  const top = (state) => (state.pos > 0 ? state.talon[state.pos - 1] : null);
  const left = (state) => state.pyr.filter(Boolean).length;
  const canDeal = (state) => state.pos < state.talon.length || (state.talon.length > 0 && state.pass < state.passes);

  /** Alle Paare und Könige als [ort, ort2 oder null]. */
  function pairs(state) {
    const open = state.pyr.map((_, k) => k).filter((k) => free(state, k)).map((k) => [`p${k}`, state.pyr[k]]);
    const t = top(state); if (t) open.push(['w', t]);
    const out = [];
    open.forEach(([a, x], i) => { if (val(x) === 13) out.push([a, null]); for (const [c, y] of open.slice(i + 1)) if (val(x) + val(y) === 13) out.push([a, c]); });
    return out;
  }
  const at = (state, place) => (place === 'w' ? top(state) : state.pyr[+place.slice(1)]);

  function take(state, places) {
    const entry = [];
    for (const p of places) {
      if (!p) continue; const id = at(state, p); entry.push([p, id]); state.gone.push(id);
      if (p === 'w') { state.talon.splice(state.pos - 1, 1); state.pos -= 1; } else state.pyr[+p.slice(1)] = null;
    }
    return entry;
  }
  /** Aufdecken oder, wenn der Stapel leer ist, den nächsten Durchgang beginnen. */
  function deal(state) {
    const old = state.pos;
    if (old < state.talon.length) { state.pos += 1; state.unseen = Math.min(state.unseen, state.talon.length - state.pos); return ['d', old, 0]; }
    state.pos = 0; state.pass += 1; return ['d', old, 1];
  }
  function undo(state, entry) {
    if (entry[0] === 'd') { [, state.pos] = entry; state.pass -= entry[2]; return; }
    for (const [p, id] of entry.slice().reverse()) { state.gone.pop(); if (p === 'w') { state.talon.splice(state.pos, 0, id); state.pos += 1; } else state.pyr[+p.slice(1)] = id; }
  }

  /**
   * Kann die Pyramide noch ganz weg? Nein, wenn eine Karte keinen Partner mehr hat: Alle vier sind
   * weg oder liegen so, dass einer den anderen festhält. Das sieht man mit bloßem Auge.
   */
  function hopeless(state) {
    const spare = {}; for (const id of state.talon) spare[val(id)] = true;
    return state.pyr.some((id, k) => id && val(id) !== 13 && !spare[13 - val(id)] && !state.pyr.some((y, j) => y && val(y) === 13 - val(id) && !(ABOVE[k] & (1 << j)) && !(ABOVE[j] & (1 << k))));
  }

  /* ----------------------------------------------------------- Löser */
  /**
   * Sucht mit Kenntnis aller Karten einen Weg, die Pyramide abzuräumen, und liefert die Schritte
   * ([ort, ort2] oder 'geben'). null heißt: in budget Stellungen nichts gefunden.
   */
  function solve(state, budget) {
    const P = state.pyr.map((id) => (id ? val(id) : 0)); const T = state.talon.map(val); const n = T.length;
    let start = 0; P.forEach((v, k) => { if (v) start |= 1 << k; });
    const mate = P.map((v, k) => P.map((w, j) => (v && w && v + w === 13 && !(ABOVE[k] & (1 << j)) && !(ABOVE[j] & (1 << k)) ? 1 << j : 0)).reduce((a, x) => a | x, 0));
    const spare = P.map((v) => T.reduce((a, t, i) => (v && v + t === 13 ? a | (1 << i) : a), 0));
    const dead = (p, t) => { for (let k = 0; k < 28; k++) if (p & (1 << k) && P[k] !== 13 && !(mate[k] & p) && !(spare[k] & t)) return true; return false; };
    const bits = (x) => { let c = 0; while (x) { x &= x - 1; c += 1; } return c; };
    // Fächer nach Güte: wenige Karten in der Pyramide und wenig Blättern zuerst
    const heaps = Array.from({ length: 400 }, () => []); const nodes = []; const seen = new Set();
    const add = (p, t, pos, pass, parent, step, cost) => {
      const key = `${p}.${t}.${pos}.${pass}`; if (seen.has(key)) return; seen.add(key); if (dead(p, t)) return;
      nodes.push([p, t, pos, pass, parent, step, cost]); heaps[Math.min(399, bits(p) * 8 + pass * 14 + (cost >> 1))].push(nodes.length - 1);
    };
    add(start, n ? (1 << n) - 1 : 0, state.pos, state.pass, -1, null, 0);
    for (let left0 = budget; left0 > 0; left0--) {
      const heap = heaps.find((h) => h.length); if (!heap) return null; const id = heap.pop(); const [p, t, pos, pass, , , cost] = nodes[id];
      if (!p) { const path = []; for (let i = id; nodes[i][4] >= 0; [, , , , i] = nodes[i]) path.unshift(nodes[i][5]); return path; }
      const open = []; for (let k = 27; k >= 0; k--) if (p & (1 << k) && !COVER[k].some((c) => p & (1 << c))) open.push(k);
      const king = open.find((k) => P[k] === 13); if (king !== undefined) { add(p & ~(1 << king), t, pos, pass, id, [`p${king}`, null], cost); continue; }   // ein freier König darf immer weg
      let w = pos - 1; while (w >= 0 && !(t & (1 << w))) w -= 1;
      open.forEach((a, i) => { for (const c of open.slice(i + 1)) if (P[a] + P[c] === 13) add(p & ~(1 << a) & ~(1 << c), t, pos, pass, id, [`p${c}`, `p${a}`], cost); if (w >= 0 && P[a] + T[w] === 13) add(p & ~(1 << a), t & ~(1 << w), pos, pass, id, [`p${a}`, 'w'], cost); });
      if (w >= 0 && T[w] === 13) add(p, t & ~(1 << w), pos, pass, id, ['w', null], cost);
      let next = pos; while (next < n && !(t & (1 << next))) next += 1;
      if (next < n) add(p, t, next + 1, pass, id, 'geben', cost + 1); else if (t && pass < state.passes) add(p, t, 0, pass + 1, id, 'geben', cost + 1);
    }
    return null;
  }

  /* --------------------------------------------------------- Spiel */
  const lay = (state, cards) => Object.assign(state, { pyr: cards.slice(0, 28), talon: cards.slice(28), pos: 0, pass: 1, gone: [], log: [], unseen: state.unseen ?? 24 });
  const FACTOR = { 3: 1, 2: 1.25, 1: 1.5 };
  /** 10 je Karte aus der Pyramide, beim Gewinn bis zu 500 für wenige Züge. Weniger Durchgänge zählen mehr. */
  function score(state) {
    const stones = (28 - left(state)) * 10; const quick = state.won ? Math.max(0, 500 - 4 * state.moves) : 0;
    return { stones, quick, total: Math.round((stones + quick) * FACTOR[state.passes]) };
  }
  const knowsStock = (state) => !state.unseen;

  /** Wie viele Züge muss man zurück, bis es wieder einen Weg gibt? null: Auch von vorn geht es nicht auf. */
  let memo = null;
  function wayBack(state) {
    const key = JSON.stringify([state.pyr, state.talon, state.pos, state.pass, state.log.length]); if (memo?.key === key) return memo.k;
    const at = (k) => { const s = kit.clone(state); for (let i = 0; i < k; i++) undo(s, s.log.pop()); return !!solve(s, 8000); };
    let lo = 0; let hi = state.log.length;   // Wer später gewinnen kann, konnte es vorher auch: halbieren genügt
    if (!state.sure && !at(hi)) hi = null; else while (lo < hi) { const mid = (lo + hi) >> 1; if (at(mid)) hi = mid; else lo = mid + 1; }
    memo = { key, k: hi }; return hi;
  }
  /** Warum geht diese Karte gerade nicht? */
  function reasons(state) {
    const why = {}; const can = new Set(pairs(state).flat().filter(Boolean).map((p) => at(state, p)));
    const lone = (id) => { const r = kit.RANK_NAMES['A23456789TJQK'[12 - val(id)]]; const n = kit.cardName(id); return { de: `${n.de} + ${r.de} = 13. Gerade ist keine passende frei`, en: `${n.en} + ${r.en} = 13. None of them is free right now` }; };
    state.pyr.forEach((id, k) => { if (id && !can.has(id)) why[id] = free(state, k) ? lone(id) : { de: 'Darauf liegen noch Karten', en: 'There are still cards on top of it' }; });
    const t = top(state); if (t && !can.has(t)) why[t] = lone(t);
    return why;
  }
  const idOf = ([a, c]) => (c ? `${a}+${c}` : a);
  const zoneOf = (p) => (p === 'w' ? 'offen' : p);

  return {
    /* Für ai.js und Tests: die KI rechnet mit denselben Regeln. */
    solve, pairs, idOf, hopeless, knowsStock, wayBack,
    after(state, step) { const s = kit.clone(state); if (step === 'geben') deal(s); else take(s, step); return s; },

    setup(ctx) {
      const state = { passes: ctx.options.runden, moves: 0, won: false, over: false, sure: false, unseen: 24, back: 0 }; let cards;
      for (let n = 0; n < 500; n++) {   // mit nur einem Durchgang geht etwa jede fünfzigste Verteilung auf
        cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
        if (!ctx.options.loesbar) break;
        if (solve(lay(state, cards), 4000)) { state.sure = true; break; }
      }
      ctx.emit({ type: 'deal' });
      return Object.assign(lay(state, cards), { start: cards });
    },

    turn: () => 0,

    legal(state) {
      if (state.over) return [];
      const list = [];
      for (const [a, c] of pairs(state)) {
        if (!c) { list.push({ id: a, card: at(state, a) }); continue; }
        list.push({ id: `${a}+${c}`, card: at(state, a), zone: zoneOf(c) }, { id: `${c}+${a}`, card: at(state, c), zone: zoneOf(a) });
      }
      if (state.pos < state.talon.length) list.push({ id: 'geben', zone: 'stapel', title: { de: 'Karte vom Stapel aufdecken', en: 'Turn up from the stock' } });
      else if (canDeal(state)) list.push({ id: 'geben', zone: 'stapel', title: { de: 'Stapel umdrehen und noch einmal durchgehen', en: 'Turn the stock over and go through it again' } });
      if (state.log.length) list.push({ id: 'zurueck', label: { de: 'Zurück', en: 'Undo' }, tone: 'blue', quiet: true, undo: true });
      if (state.log.length) list.push({ id: 'neu', label: { de: 'Von vorn', en: 'Restart' }, tone: 'muted', quiet: true, confirm: { de: 'Alle Karten liegen dann wieder wie am Anfang. Deine Züge zählen weiter.', en: 'All cards go back to where they started. Your moves keep counting.' } });
      list.push({ id: 'aufgeben', label: { de: 'Aufgeben', en: 'Give up' }, tone: 'muted', quiet: true, confirm: { de: 'Die Partie endet und zählt als verloren.', en: 'The game ends and counts as lost.' } });
      return list;
    },

    apply(state, seat, id, ctx) {
      if (id === 'aufgeben') { state.over = true; return; }
      state.moves += 1; if (id === 'zurueck' || id === 'neu') state.back += 1;
      if (id === 'zurueck') { ctx.emit({ type: 'sound', name: 'undo' }); undo(state, state.log.pop()); return; }
      if (id === 'neu') { lay(state, state.start); ctx.emit({ type: 'deal' }); return; }
      if (id === 'geben') { state.log.push(deal(state)); ctx.emit({ type: 'flip' }); return; }
      state.log.push(take(state, id.split('+')));
      if (!left(state)) { state.won = true; state.over = true; state.log = []; ctx.emit({ type: 'cheer', faces: state.gone.slice().reverse().map(kit.face) }); }
    },

    explain(state, seat, id) {
      if (id === 'geben') return state.pos < state.talon.length ? { de: 'ich würde weiter aufdecken', en: 'I would turn up another card' } : { de: 'im nächsten Durchgang passt mehr', en: 'more will fit on the next pass' };
      if (id === 'aufgeben') return { de: 'diese Pyramide geht auch von vorn nicht auf', en: 'this pyramid cannot be cleared, not even from the start' };
      if (id === 'neu') return { de: 'das ist kürzer, als alles einzeln zurückzunehmen', en: 'that is quicker than undoing move by move' };
      if (id === 'zurueck') { const k = knowsStock(state) || state.sure ? wayBack(state) : 1; return k > 1 ? { de: `nach ${k} Zügen zurück gibt es wieder einen Weg`, en: `${k} moves back there is a way again` } : { de: 'von hier aus finde ich keinen Weg zum Gewinn', en: 'I see no way to win from here' }; }
      const places = id.split('+'); const s = kit.clone(state); const before = s.pyr.filter((_, k) => free(s, k)).length; const gone = places.filter((p) => p !== 'w').length; take(s, places);
      const opens = s.pyr.filter((_, k) => free(s, k)).length - before + gone;
      const what = places[1] ? { de: `mit ${kit.cardName(at(state, places[1])).de}`, en: `with the ${kit.cardName(at(state, places[1])).en}` } : { de: 'der König geht allein weg', en: 'the king goes on its own' };
      if (!left(s)) return { de: `${what.de}, dann ist alles abgeräumt`, en: `${what.en}, and everything is cleared` };
      return opens ? { de: `${what.de}, das macht ${opens === 1 ? 'eine Karte' : `${opens} Karten`} frei`, en: `${what.en}, that frees ${opens === 1 ? 'a card' : `${opens} cards`}` } : what;
    },

    view(state) {
      const n = left(state); const s = score(state); const stuck = !pairs(state).length && !canDeal(state);
      let prompt = { de: n === 1 ? 'Noch eine Karte in der Pyramide' : `Noch ${n} Karten in der Pyramide`, en: n === 1 ? 'One card left in the pyramid' : `${n} cards left in the pyramid` };
      if (state.won) prompt = { de: 'Alles abgeräumt!', en: 'All cleared!' };
      else if (!state.over && (stuck || hopeless(state))) {
        const why = stuck ? { de: 'Kein Paar mehr möglich.', en: 'No pairs left.' } : { de: 'Diese Pyramide geht nicht mehr auf.', en: 'This pyramid can no longer be cleared.' };
        prompt = state.log.length ? state.sure ? { de: `${why.de} Nimm Züge zurück oder fang von vorn an.`, en: `${why.en} Undo some moves or restart.` } : { de: `${why.de} Nimm Züge zurück oder gib im Menü neu.`, en: `${why.en} Undo some moves or deal again from the menu.` } : { de: `${why.de} Im Menü gibt es eine neue Partie.`, en: `${why.en} The menu has a new game.` };
      }
      const zones = state.pyr.map((id, k) => ({ id: `p${k}`, kind: 'stack', level: ROW[k], at: [3 - ROW[k] / 2 + col(k), ROW[k] * 0.5], wide: [4 - ROW[k] / 2 + col(k), ROW[k] * 0.5], label: { de: `Reihe ${ROW[k] + 1}, Karte ${col(k) + 1}`, en: `Row ${ROW[k] + 1}, card ${col(k) + 1}` }, cards: id ? [kit.show(id, free(state, k) || state.over ? {} : { dim: true })] : [] }));
      zones.push({ id: 'stapel', kind: 'stack', at: [2, 4.25], wide: [0, 0], label: { de: 'Stapel', en: 'Stock' }, empty: { text: canDeal(state) ? '↻' : '' }, count: state.talon.length - state.pos, cards: state.pos < state.talon.length ? kit.hide(1, 'st') : [] });
      zones.push({ id: 'offen', kind: 'stack', at: [3, 4.25], wide: [1, 0], empty: {}, label: { de: 'Offene Karte', en: 'Open card' }, cards: state.talon.slice(Math.max(0, state.pos - 2), state.pos).map((c) => kit.show(c, { from: 'stapel' })) });
      zones.push({ id: 'weg', kind: 'stack', home: true, at: [4, 4.25], wide: [8.2, 0], empty: {}, label: { de: 'Weggenommen', en: 'Removed' }, cards: state.gone.slice(-2).map((c) => kit.show(c, { dim: true })) });
      return {
        phase: state.over ? 'ende' : 'spiel', board: { cols: 7, wide: 10.2, dock: [8.2, 2], source: 'stapel', pair: true, why: state.over ? {} : reasons(state) }, dealer: null, prompt,
        tip: state.moves < 3 && !state.over ? { de: 'Tipp zwei helle Karten an, die zusammen 13 ergeben: Bube 11, Dame 12, Ass 1. Der König zählt 13 und geht allein.', en: 'Tap two bright cards that add up to 13: jack 11, queen 12, ace 1. The king counts 13 and goes on its own.' } : null,
        seats: [{ cards: 0 }], zones,
        facts: [{ label: { de: 'Punkte', en: 'Points' }, value: String(s.total) }, { label: { de: 'Züge', en: 'Moves' }, value: String(state.moves) }, { label: { de: 'Durchgang', en: 'Pass' }, value: { de: `${state.pass} von ${state.passes}`, en: `${state.pass} of ${state.passes}` } }],
      };
    },

    result(state) {
      if (!state.over) return null;
      const feats = state.won ? [state.back === 0 && 'glatt', state.pass === 1 && 'einmal', state.pass === 1 && state.back === 0 && 'blind'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      const s = score(state); const n = 28 - left(state); const f = FACTOR[state.passes];
      return {
        points: [s.total], winners: state.won ? [0] : [], pay: state.won ? { 3: 20, 2: 30, 1: 45 }[state.passes] : 0,
        title: state.won ? { de: `Pyramide abgeräumt in ${state.moves} Zügen`, en: `Pyramid cleared in ${state.moves} moves` } : { de: 'Aufgegeben', en: 'Given up' },
        lines: [
          { label: { de: `${n} Karten aus der Pyramide`, en: `${n} cards from the pyramid` }, value: String(s.stones) },
          ...(state.won ? [{ label: { de: 'Wenige Züge', en: 'Few moves' }, value: `+${s.quick}` }] : []),
          ...(f > 1 ? [{ label: { de: state.passes === 1 ? 'Nur ein Durchgang' : 'Nur zwei Durchgänge', en: state.passes === 1 ? 'Only one pass' : 'Only two passes' }, value: `× ${String(f).replace('.', ',')}` }] : []),
        ],
        total: String(s.total), ...(feats.length ? { feats: [feats] } : {}),
        notes: !state.won && state.sure ? [{ de: 'Diese Pyramide war lösbar. Beim nächsten Mal klappt es bestimmt.', en: 'This pyramid could be cleared. You will get the next one.' }] : [],
      };
    },

    /** Unbekannt ist nur der Stapel im ersten Durchgang. Bei lösbaren Spielen darf der Tippgeber ihn kennen, siehe Solitär. */
    determinize(state, seat, rng) {
      const s = kit.clone(state); if (s.sure || knowsStock(s)) return s;
      const cut = s.talon.length - s.unseen; s.talon = [...s.talon.slice(0, cut), ...kit.shuffle(s.talon.slice(cut), rng)];
      return s;
    },
  };
};
