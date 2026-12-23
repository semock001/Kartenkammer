/*
 * Spider. Ein Spieler, 104 Karten, zehn Reihen, acht Folgen vom König bis zum Ass.
 *
 * Zustand: cols[k] = { down: [verdeckt], up: [offen] }, stock = restliche Karten,
 * done = fertige Folgen (je 13 Karten). log hält kurze Einträge zum Zurücknehmen:
 * ['m', von, nach, Anzahl, aufgedeckt], ['g'] fürs Geben, ['f', Reihe, aufgedeckt] für
 * eine fertige Folge.
 */
export default (kit) => {
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const val = (id) => VALUE[id[1]];
  const last = (list) => list[list.length - 1];
  const SUITS = { 1: ['S'], 2: ['S', 'H'], 4: ['S', 'H', 'C', 'D'] };

  /** 104 Karten mit einer, zwei oder vier Farben. Die Exemplare sind durchgezählt. */
  function buildCards(suits) {
    const out = [];
    for (let n = 0; n < 8; n++) for (const r of Object.keys(VALUE)) out.push(`${suits[n % suits.length]}${r}.${Math.floor(n / suits.length)}`);
    return out;
  }
  /** Ab hier abwärts liegt eine Folge in einer Farbe, die man zusammen bewegen darf. */
  function runStart(up) {
    let i = up.length - 1;
    while (i > 0 && up[i - 1][0] === up[i][0] && val(up[i - 1]) === val(up[i]) + 1) i -= 1;
    return i;
  }
  const empty = (col) => !col.up.length;
  /** Gegeben wird nur, wenn keine Reihe leer ist. Liegen weniger als zehn Karten, geht es trotzdem. */
  const canDeal = (state) => state.stock.length > 0 && (!state.cols.some(empty) || kit.sum(state.cols, (c) => c.up.length + c.down.length) < 10);

  /** Alle Kartenzüge als { from, i, to, card }, je Karte der beste Platz zuerst. */
  function moves(state) {
    const out = [];
    state.cols.forEach((col, from) => {
      if (empty(col)) return;
      for (let i = runStart(col.up); i < col.up.length; i++) {
        const id = col.up[i]; const same = []; const other = []; const free = [];
        state.cols.forEach((to, k) => {
          if (k === from) return;
          if (empty(to)) { if (i > 0 || col.down.length) free.push({ from, i, to: k, card: id }); } else if (val(last(to.up)) === val(id) + 1) {
            if (last(to.up)[0] === id[0]) same.push({ from, i, to: k, card: id, len: to.up.length - runStart(to.up) }); else other.push({ from, i, to: k, card: id });
          }
        });
        same.sort((a, b) => b.len - a.len);
        out.push(...same, ...other, ...free);
      }
    });
    return out;
  }
  const idOf = (m) => `${m.from}.${m.i}>${m.to}`;
  const reveal = (col) => { if (empty(col) && col.down.length) { col.up.push(col.down.pop()); return 1; } return 0; };

  function carry(state, m) {
    const col = state.cols[m.from]; const cards = col.up.splice(m.i); const flip = reveal(col);
    state.cols[m.to].up.push(...cards); state.log.push(['m', m.from, m.to, cards.length, flip]);
    return flip;
  }
  /** Reihe, in der eine vollständige Folge liegt, oder -1. */
  const finished = (state) => state.cols.findIndex(({ up }) => up.length >= 13 && val(last(up)) === 1 && up.length - runStart(up) >= 13);
  function undo(state) {
    let e = state.log.pop();
    while (e[0] === 'f') {   // fertige Folge zurücklegen, dann den Zug davor
      const col = state.cols[e[1]]; if (e[2]) col.down.push(col.up.pop()); col.up.push(...state.done.pop()); e = state.log.pop();
    }
    if (e[0] === 'g') { for (let k = 9; k >= 0; k--) state.stock.push(state.cols[k].up.pop()); return; }
    const [, from, to, n, flip] = e; const cards = state.cols[to].up.splice(-n); const col = state.cols[from];
    if (flip) col.down.push(col.up.pop());
    col.up.push(...cards);
  }

  function lay(state, cards) {
    const rest = cards.slice(); state.cols = [];
    for (let k = 0; k < 10; k++) { const c = rest.splice(0, k < 4 ? 6 : 5); state.cols.push({ down: c.slice(0, -1), up: c.slice(-1) }); }
    return Object.assign(state, { stock: rest, done: [], log: [] });
  }
  const hiddenLeft = (state) => kit.sum(state.cols, (c) => c.down.length);
  /** 100 je Folge, beim Gewinn 500 minus Züge dazu, mal Schwierigkeit. */
  function score(state) {
    const runs = state.done.length * 100; const quick = state.won ? Math.max(0, 500 - state.moves) : 0; const times = { 1: 1, 2: 2, 4: 3 }[state.suits];
    return { runs, quick, times, total: (runs + quick) * times };
  }

  return {
    moves, idOf, canDeal,   // für ai.js

    setup(ctx) {
      const suits = ctx.options.farben;
      const cards = kit.shuffle(buildCards(SUITS[suits]), ctx.rng);
      ctx.emit({ type: 'deal' });
      return { ...lay({}, cards), start: cards, suits, moves: 0, won: false, over: false, back: 0 };
    },

    turn: (state) => (finished(state) >= 0 ? null : 0),
    auto: (state) => (!state.over && finished(state) >= 0 ? { id: 'folge', delay: 520 } : null),

    legal(state) {
      if (state.over || finished(state) >= 0) return [];
      const list = moves(state).map((m) => ({ id: idOf(m), card: m.card, zone: `t${m.to}` }));
      if (canDeal(state)) list.push({ id: 'geben', zone: 'stapel', title: { de: 'Zehn neue Karten geben', en: 'Deal ten new cards' } });
      if (state.log.length) list.push({ id: 'zurueck', label: { de: 'Zurück', en: 'Undo' }, tone: 'blue', quiet: true, undo: true });
      if (state.log.length) list.push({ id: 'neu', label: { de: 'Von vorn', en: 'Restart' }, tone: 'muted', quiet: true, confirm: { de: 'Alle Karten liegen dann wieder wie am Anfang. Deine Züge zählen weiter.', en: 'All cards go back to where they started. Your moves keep counting.' } });
      list.push({ id: 'aufgeben', label: { de: 'Aufgeben', en: 'Give up' }, tone: 'muted', quiet: true, confirm: { de: 'Die Partie endet und zählt als verloren.', en: 'The game ends and counts as lost.' } });
      return list;
    },

    apply(state, seat, id, ctx) {
      if (id === 'folge') {
        const k = finished(state); const col = state.cols[k]; const run = col.up.splice(-13); const flip = reveal(col);
        state.done.push(run); state.log.push(['f', k, flip]);
        ctx.emit({ type: 'bonus', seat: 0, text: { de: `${state.done.length} von 8`, en: `${state.done.length} of 8` } });
        if (state.done.length === 8) { state.won = true; state.over = true; state.log = []; ctx.emit({ type: 'cheer', faces: state.done.flat().filter((_, i) => i % 2).map(kit.face) }); }
        return;
      }
      if (id === 'aufgeben') { state.over = true; return; }
      state.moves += 1; if (id === 'zurueck' || id === 'neu') state.back += 1;
      if (id === 'zurueck') { undo(state); ctx.emit({ type: 'sound', name: 'undo' }); }
      else if (id === 'neu') { lay(state, state.start); ctx.emit({ type: 'deal' }); } else if (id === 'geben') { for (const col of state.cols) if (state.stock.length) col.up.push(state.stock.pop()); state.log.push(['g']); ctx.emit({ type: 'deal' }); } else if (carry(state, moves(state).find((m) => idOf(m) === id))) ctx.emit({ type: 'flip' });
    },

    explain(state, seat, id) {
      if (id === 'geben') return { de: 'auf dem Tisch ist nichts mehr zu ordnen', en: 'there is nothing left to tidy up' };
      if (id === 'aufgeben') return { de: 'hier ist kein Zug mehr möglich', en: 'no move is possible here' };
      if (id === 'zurueck') return { de: 'von hier aus komme ich nicht weiter', en: 'I cannot get any further from here' };
      const m = moves(state).find((x) => idOf(x) === id); if (!m) return null;
      const col = state.cols[m.from]; const under = last(state.cols[m.to].up);
      const goal = under ? { de: `auf ${kit.cardName(under).de}`, en: `onto the ${kit.cardName(under).en}` } : { de: 'in die leere Reihe', en: 'to the empty column' };
      if (m.i === 0 && col.down.length) return { de: `${goal.de}, das deckt eine Karte auf`, en: `${goal.en}, that turns up a card` };
      if (m.i === 0) return { de: `${goal.de}, das macht eine Reihe frei`, en: `${goal.en}, that clears a column` };
      return goal;
    },

    view(state) {
      const hidden = hiddenLeft(state); const s = score(state); const waits = state.stock.length > 0 && !canDeal(state);
      let prompt;
      if (state.won) prompt = { de: 'Alle acht Folgen sind fertig!', en: 'All eight sequences are complete!' };
      else if (finished(state) >= 0) prompt = { de: 'Eine ganze Folge!', en: 'A complete sequence!' };
      else if (!moves(state).length && !state.stock.length) prompt = state.log.length ? { de: 'Kein Zug mehr möglich. Nimm Züge zurück oder fang von vorn an.', en: 'No moves left. Undo some or restart.' } : { de: 'Kein Zug mehr möglich. Im Menü gibt es eine neue Partie.', en: 'No moves left. The menu has a new game.' };
      else if (!moves(state).length && canDeal(state)) prompt = { de: 'Hier passt nichts mehr. Tipp auf den Stapel für neue Karten.', en: 'Nothing fits any more. Tap the stock for new cards.' };
      else if (waits) prompt = { de: 'Neue Karten gibt es erst, wenn keine Reihe leer ist', en: 'New cards only come when no column is empty' };
      else prompt = hidden ? { de: hidden === 1 ? 'Noch eine Karte verdeckt' : `Noch ${hidden} Karten verdeckt`, en: hidden === 1 ? 'One card still face down' : `${hidden} cards still face down` } : { de: 'Alle Karten liegen offen', en: 'All cards are face up' };
      const zones = [
        { id: 'fertig', kind: 'row', home: true, at: [0, 0, 'right'], wide: [10.6, 1.1, 'down'], empty: { text: 'K' }, label: { de: 'Fertige Folgen', en: 'Finished sequences' }, cards: state.done.map((run) => kit.show(run[0])) },
        { id: 'stapel', kind: 'stack', at: [9, 0], wide: [10.6, 0], empty: {}, label: { de: 'Stapel', en: 'Stock' }, count: state.stock.length, badge: `${state.stock.length / 10}×`, cards: state.stock.length ? kit.hide(1, 'st') : [] },
        ...state.cols.map((c, k) => ({ id: `t${k}`, kind: 'column', at: [k, 1.14], wide: [k, 0], empty: {}, label: { de: `Reihe ${k + 1}`, en: `Column ${k + 1}` }, cards: [...kit.hide(c.down.length, `v${k}-`), ...c.up.map((id) => kit.show(id, { from: 'stapel' }))] })),
      ];
      return {
        phase: state.over ? 'ende' : 'spiel', board: { cols: 10, wide: 12.1, dock: [10.2, 1.85], source: 'stapel' }, dealer: null, prompt,
        tip: state.moves < 2 && !state.over ? { de: state.suits === 1 ? 'Leg Karten absteigend aufeinander, bis eine Reihe vom König bis zum Ass fertig ist. Antippen genügt.' : 'Zusammen bewegen kannst du nur Karten derselben Farbe. Bau möglichst farbrein.', en: state.suits === 1 ? 'Build downwards until a column runs from king to ace. A tap is enough.' : 'You can only move cards of the same suit together. Try to keep suits pure.' } : null,
        seats: [{ cards: 0 }], zones,
        facts: [{ label: { de: 'Folgen', en: 'Sequences' }, value: { de: `${state.done.length} von 8`, en: `${state.done.length} of 8` } }, { label: { de: 'Punkte', en: 'Points' }, value: String(s.total) }, { label: { de: 'Züge', en: 'Moves' }, value: String(state.moves) }],
      };
    },

    result(state) {
      if (!state.over) return null;
      const feats = state.won ? [state.back === 0 && 'glatt', state.suits > 1 && 'zwei', state.suits > 2 && 'vier'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      const s = score(state); const n = state.done.length;
      return {
        points: [s.total], winners: state.won ? [0] : [], pay: state.won ? { 1: 20, 2: 45, 4: 90 }[state.suits] : 0,
        title: state.won ? { de: `Alle Folgen fertig in ${state.moves} Zügen`, en: `All sequences complete in ${state.moves} moves` } : { de: 'Aufgegeben', en: 'Given up' },
        lines: [
          { label: { de: n === 1 ? 'Eine fertige Folge' : `${n} fertige Folgen`, en: n === 1 ? 'One finished sequence' : `${n} finished sequences` }, value: String(s.runs) },
          ...(state.won ? [{ label: { de: 'Wenige Züge', en: 'Few moves' }, value: `+${s.quick}` }] : []),
          ...(s.times > 1 ? [{ label: { de: `${state.suits === 2 ? 'Zwei' : 'Vier'} Farben`, en: `${state.suits === 2 ? 'Two' : 'Four'} suits` }, value: `× ${s.times}` }] : []),
        ],
        total: String(s.total), ...(feats.length ? { feats: [feats] } : {}),
      };
    },

    /** Es gibt keinen Gegner, dem es schadet: Der Tippgeber darf die Karten kennen, damit er nicht in Sackgassen führt. */
    determinize: (state) => kit.clone(state),
  };
};
