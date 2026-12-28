/*
 * Spider. Ein Spieler, 104 Karten, zehn Reihen, acht Folgen vom König bis zum Ass.
 *
 * Zustand: cols[k] = { down: [verdeckt], up: [offen] }, stock = restliche Karten,
 * done = fertige Folgen (je 13 Karten). log hält kurze Einträge zum Zurücknehmen:
 * ['m', von, nach, Anzahl, aufgedeckt], ['g', Karten] fürs Geben, ['f', Reihe, aufgedeckt] für
 * eine fertige Folge, die von selbst geht, ['a', Reihe, aufgedeckt] für eine, die man selbst abräumt.
 *
 * art = 'klein' (ein Kartenspiel, sieben Reihen) oder 'skorpion', ohne Angabe das große Spider.
 * rules = nur die Hausregeln, die vom Üblichen abweichen: mixed ('farbe' oder 'egal': so gemischt dürfen Folgen
 * wandern), holes (Geben trotz leerer Reihe), hand (fertige Folgen selbst abräumen), open (alles offen),
 * any (Skorpion: jede Karte in die leere Reihe).
 */
export default (kit) => {
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const val = (id) => VALUE[id[1]];
  const last = (list) => list[list.length - 1];
  const SUITS = { 1: ['S'], 2: ['S', 'H'], 4: ['S', 'H', 'C', 'D'] };

  const R = (state) => state.rules || {};             // ältere Spielstände kennen keine Hausregeln
  const scorpion = (state) => state.art === 'skorpion';
  /** So viele Folgen sind zu bilden. */
  const runs = (state) => (state.art ? 4 : 8);
  const red = (id) => id[0] === 'H' || id[0] === 'D';

  /** Je Folge 13 Karten, mit einer, zwei oder vier Farben. Die Exemplare sind durchgezählt. */
  function buildCards(suits, count = 8) {
    const out = [];
    for (let n = 0; n < count; n++) for (const r of Object.keys(VALUE)) out.push(`${suits[n % suits.length]}${r}.${Math.floor(n / suits.length)}`);
    return out;
  }
  /** Ab hier abwärts liegt eine Folge in einer Farbe. Mit mixed gelockert: gleiche Farbe (Rot oder Schwarz) oder ganz egal. */
  function runStart(up, mixed) {
    let i = up.length - 1; const same = mixed === 'egal' ? () => true : mixed ? (a, b) => red(a) === red(b) : (a, b) => a[0] === b[0];
    while (i > 0 && same(up[i - 1], up[i]) && val(up[i - 1]) === val(up[i]) + 1) i -= 1;
    return i;
  }
  const empty = (col) => !col.up.length;
  /** Gegeben wird nur, wenn keine Reihe leer ist. Liegen weniger Karten da, als es Reihen gibt, geht es trotzdem. */
  const canDeal = (state) => state.stock.length > 0 && (!!R(state).holes || scorpion(state) || !state.cols.some(empty) || kit.sum(state.cols, (c) => c.up.length + c.down.length) < state.cols.length);

  /** Alle Kartenzüge als { from, i, to, card }, je Karte der beste Platz zuerst. */
  function moves(state) {
    const out = []; const { mixed, any } = R(state); const wild = scorpion(state);
    state.cols.forEach((col, from) => {
      if (empty(col)) return;
      for (let i = wild ? 0 : runStart(col.up, mixed); i < col.up.length; i++) {   // Skorpion: jede offene Karte mit allem, was auf ihr liegt
        const id = col.up[i]; const same = []; const other = []; const free = [];
        state.cols.forEach((to, k) => {
          if (k === from) return;
          if (empty(to)) { if ((i > 0 || col.down.length) && (!wild || any || val(id) === 13)) free.push({ from, i, to: k, card: id }); } else if (val(last(to.up)) === val(id) + 1) {
            if (last(to.up)[0] === id[0]) same.push({ from, i, to: k, card: id, len: to.up.length - runStart(to.up) }); else if (!wild) other.push({ from, i, to: k, card: id });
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
    if (e[0] === 'a') { const col = state.cols[e[1]]; if (e[2]) col.down.push(col.up.pop()); col.up.push(...state.done.pop()); return; }
    if (e[0] === 'g') { for (let k = (e[1] ?? 10) - 1; k >= 0; k--) state.stock.push(state.cols[k].up.pop()); return; }
    const [, from, to, n, flip] = e; const cards = state.cols[to].up.splice(-n); const col = state.cols[from];
    if (flip) col.down.push(col.up.pop());
    col.up.push(...cards);
  }

  function lay(state, cards) {
    const rest = cards.slice(); state.cols = [];
    if (state.art === 'klein') for (let k = 0; k < 7; k++) { const c = rest.splice(0, k + 1); state.cols.push({ down: c.slice(0, -1), up: c.slice(-1) }); }
    else if (state.art) for (let k = 0; k < 7; k++) { const c = rest.splice(0, 7); state.cols.push(k < 4 ? { down: c.slice(0, 3), up: c.slice(3) } : { down: [], up: c }); }   // Skorpion: vorn liegen je drei verdeckt
    else for (let k = 0; k < 10; k++) { const c = rest.splice(0, k < 4 ? 6 : 5); state.cols.push({ down: c.slice(0, -1), up: c.slice(-1) }); }
    return Object.assign(state, { stock: rest, done: [], log: [] });
  }
  const hiddenLeft = (state) => kit.sum(state.cols, (c) => c.down.length);
  /** Mehr Farben zählen mehr. Wer gemischte Folgen bewegen darf, bekommt davon die Hälfte. */
  const factor = (state) => { const full = scorpion(state) ? 2 : { 1: 1, 2: 2, 4: 3 }[state.suits]; return R(state).mixed ? (full + 1) / 2 : full; };
  /** 100 je Folge, beim Gewinn 500 minus Züge dazu, mal Schwierigkeit. */
  function score(state) {
    const laid = state.done.length * 100; const quick = state.won ? Math.max(0, 500 - state.moves) : 0; const times = factor(state);
    return { runs: laid, quick, times, total: Math.round((laid + quick) * times) };
  }
  /** Eine fertige Folge verlässt den Tisch. */
  function clear(state, k, sign, ctx) {
    const col = state.cols[k]; const run = col.up.splice(-13); const flip = reveal(col); const all = runs(state);
    state.done.push(run); state.log.push([sign, k, flip]);
    ctx.emit({ type: 'bonus', seat: 0, text: { de: `${state.done.length} von ${all}`, en: `${state.done.length} of ${all}` } });
    if (state.done.length === all) { state.won = true; state.over = true; state.log = []; ctx.emit({ type: 'cheer', faces: state.done.flat().filter((_, i) => all < 8 || i % 2).map(kit.face) }); }
  }
  /** Alle Reihen, in denen vorn eine vollständige Folge liegt. */
  const ready = (state) => state.cols.map((_, k) => k).filter((k) => { const { up } = state.cols[k]; return up.length >= 13 && val(last(up)) === 1 && up.length - runStart(up) >= 13; });
  const flows = (state) => !R(state).hand && finished(state) >= 0;   // geht gerade eine Folge von selbst weg?

  /* ----------------------------------------------------------- Löser */
  /*
   * Für die Spielweisen mit nur einem Kartenspiel. Gesucht wird mit begrenzter Breite und Kenntnis aller Karten,
   * Stufe für Stufe: erst ordnen, dann aus den besten Ständen geben. Karten sind Zahlen (Farbe × 16 + Wert, ungerade
   * Farben sind rot), Reihen werden geteilt und nur bei Änderungen kopiert. Liefert die Züge oder null, was nur
   * „nicht gefunden“ heißt. Es zählt keine Uhr, damit das Geben wiederholbar bleibt.
   */
  const NUM = (id) => 'SHCD'.indexOf(id[0]) * 16 + val(id);
  function solve(state, wide) {
    const { mixed, any, holes } = R(state); const wild = scorpion(state); const v = (c) => c & 15;
    const linked = (a, b) => a === b + 1 || (!!mixed && v(a) === v(b) + 1 && (mixed === 'egal' || !((a ^ b) & 16)));
    /** Bewertung einer Reihe. Beim Skorpion stört vor allem, was auf seinem eigenen Nachfolger liegt. */
    const worth = (d, u, start) => {
      if (!u.length) return wild ? 8 : 34; let n = (wild ? -16 : -14) * d.length + (!d.length && v(u[0]) === 13 ? 7 : 0);
      for (let i = 1; i < u.length; i++) {
        if (u[i - 1] === u[i] + 1) n += wild ? 10 : i >= start ? 8 : 7;
        else if (wild) { for (let j = 0; j < i; j++) if (u[i] === u[j] + 1) { n -= 9; break; } } else n += v(u[i - 1]) === v(u[i]) + 1 ? (linked(u[i - 1], u[i]) ? 4 : 2) : -7;
      }
      return n;
    };
    const column = (d, u) => {
      let pure = u.length - 1; while (pure > 0 && u[pure - 1] === u[pure] + 1) pure -= 1; let start = Math.max(0, pure); if (mixed) while (start > 0 && linked(u[start - 1], u[start])) start -= 1;
      return { d, u, start: wild ? 0 : start, pure, worth: worth(d, u, start), key: `${d.length}:${String.fromCharCode(...u)}` };
    };
    /** Reihe mit neuen Karten am Ende. Eine fertige Folge geht gleich weg: [Reihe, 0 oder 1]. */
    const grow = (c, cards) => {
      const u = c.u.concat(cards); const col = column(c.d, u); if (u.length - col.pure < 13 || v(u[u.length - 1]) !== 1) return [col, 0];
      const rest = u.slice(0, -13); return [!rest.length && c.d.length ? column(c.d.slice(0, -1), c.d.slice(-1)) : column(c.d, rest), 1];
    };
    const node = (cols, done, stock, id, parent) => { let score = done * (wild ? 150 : 200); for (const c of cols) score += c.worth; return { cols, done, stock, score, id, parent }; };
    const path = (n) => { const out = []; for (let x = n; x.parent; x = x.parent) out.unshift(x.id); return out; };
    const keyOf = (cols) => cols.map((c) => c.key).sort().join('|');
    let beam = [node(state.cols.map((c) => column(c.down.map(NUM), c.up.map(NUM))), state.done.length, state.stock.map(NUM), null, null)];
    for (;;) {
      const seen = new Set(beam.map((n) => keyOf(n.cols))); const pool = beam.slice(); let top = -1e9; let still = 0;
      for (let deep = 0; deep < 60 && beam.length && still < (wild ? 60 : 9); deep++) {
        const all = [];
        for (const n of beam) for (let from = 0; from < n.cols.length; from++) {
          const a = n.cols[from];
          for (let i = a.start; i < a.u.length; i++) {
            let used = false;
            for (let to = 0; to < n.cols.length; to++) {
              const b = n.cols[to]; if (to === from) continue;
              if (!b.u.length) { if (used || (i === 0 && !a.d.length) || (wild && !any && v(a.u[i]) !== 13)) continue; used = true; } else { const e = b.u[b.u.length - 1]; if (wild ? e !== a.u[i] + 1 : v(e) !== v(a.u[i]) + 1) continue; }
              const rest = a.u.slice(0, i); const [col, one] = grow(b, a.u.slice(i)); const cols = n.cols.slice(); cols[to] = col; cols[from] = !rest.length && a.d.length ? column(a.d.slice(0, -1), a.d.slice(-1)) : column(a.d, rest);
              const x = node(cols, n.done + one, n.stock, `${from}.${i}>${to}`, n); if (x.done === runs(state)) return path(x);
              const key = keyOf(cols); if (seen.has(key)) continue; seen.add(key); all.push(x);
            }
          }
        }
        all.sort((a, b) => b.score - a.score); beam = all.slice(0, wide); pool.push(...beam); if (beam.length && beam[0].score > top) { top = beam[0].score; still = 0; } else still += 1;
      }
      // Geben, von den besten Ständen aus. Reihen, die leer sind, verbieten es sonst
      const next = pool.filter((n) => n.stock.length && (wild || holes || !n.cols.some((c) => !c.u.length) || kit.sum(n.cols, (c) => c.u.length) < n.cols.length)).sort((a, b) => b.score - a.score).slice(0, wide);
      if (!next.length) return null;
      beam = next.map((n) => { const cols = n.cols.slice(); const stock = n.stock.slice(); let { done } = n; for (let k = 0; k < cols.length && stock.length; k++) { const [col, one] = grow(cols[k], [stock.pop()]); cols[k] = col; done += one; } return node(cols, done, stock, 'geben', n); });
      const won = beam.find((n) => n.done === runs(state)); if (won) return path(won);
    }
  }
  /** Wie viele Züge muss man zurück, bis es wieder einen Weg zum Gewinn gibt? null: von keiner Stelle aus gefunden. */
  let memo = null;
  function wayBack(state) {
    const key = JSON.stringify([state.cols, state.stock.length, state.log.length]); if (memo?.key === key) return memo.k;
    const s = kit.clone(state); let k = 0; let found = null; let step = 1; let left = 14;   // erst kleine, dann größere Schritte
    while (left-- > 0) { for (let i = 0; i < step && s.log.length; i++) { undo(s); k += 1; } if (solve(s, state.wide || 60)) { found = k; break; } if (!s.log.length) break; if (k >= 6) step = Math.max(2, Math.ceil(s.log.length / (left + 1))); }
    memo = { key, k: found }; return found;
  }

  /** Nur mit Hausregeln: Warum geht diese offene Karte nicht? */
  function reasons(state) {
    const why = {}; const can = new Set(moves(state).map((m) => m.card)); const { open, mixed, hand } = R(state); if (hand) for (const k of ready(state)) can.add(state.cols[k].up.at(-13));
    for (const col of state.cols) {
      if (open) for (const id of col.down) why[id] = { de: 'Darauf liegen noch andere Karten', en: 'There are still other cards on top of it' };
      const start = scorpion(state) ? 0 : runStart(col.up, mixed);
      col.up.forEach((id, i) => {
        if (can.has(id)) return; const n = kit.cardName(`${id[0]}${'A23456789TJQK'[val(id)] || 'K'}`);
        why[id] = i < start ? { de: 'Was darauf liegt, gehört nicht zu dieser Folge', en: 'What lies on top does not belong to this run' } : scorpion(state) ? val(id) === 13 ? { de: 'Ein König braucht eine leere Reihe', en: 'A king needs an empty column' } : { de: `Sie passt nur auf ${n.de}, und die liegt nicht frei`, en: `It only fits on the ${n.en}, and that is not free` } : { de: 'Dafür passt gerade keine Reihe', en: 'No column fits that right now' };
      });
    }
    return why;
  }

  return {
    moves, idOf, canDeal, runs, solve, wayBack,   // für ai.js

    setup(ctx) {
      const o = ctx.options; const art = o.art === 'spider' ? null : o.art; const wild = art === 'skorpion'; const suits = wild ? 4 : o.farben;
      const rules = { ...(!wild && o.bewegen !== 'zeichen' && { mixed: o.bewegen }), ...(!wild && o.luecken && { holes: true }), ...(!o.selbst && { hand: true }), ...(o.offen && { open: true }), ...(wild && o.jede && { any: true }) };
      const extra = { ...(art && { art }), ...(Object.keys(rules).length && { rules }) };
      const pack = buildCards(SUITS[suits], art ? 4 : 8); let cards = kit.shuffle(pack, ctx.rng);
      if (art && o.loesbar) {   // Mit einem Kartenspiel lässt sich vorher ein ganzer Weg suchen. wide merkt sich, wie breit: So findet der Tipp denselben wieder
        const wide = wild ? (rules.any ? 12 : 40) : suits < 4 ? 12 : rules.mixed ? 30 : 120;
        for (let n = 0; n < (wild ? 80 : 40); n++) { if (solve(lay({ ...extra }, cards), wide)) { Object.assign(extra, { sure: true, wide }); break; } cards = kit.shuffle(pack, ctx.rng); }
      }
      ctx.emit({ type: 'deal' });
      return { ...lay({ ...extra }, cards), start: cards, suits, moves: 0, won: false, over: false, back: 0 };
    },

    turn: (state) => (flows(state) ? null : 0),
    auto: (state) => (!state.over && flows(state) ? { id: 'folge', delay: 520 } : null),

    legal(state) {
      if (state.over || flows(state)) return [];
      const list = R(state).hand ? ready(state).map((k) => ({ id: `ab${k}`, card: state.cols[k].up.at(-13), zone: 'fertig' })) : [];
      list.push(...moves(state).map((m) => ({ id: idOf(m), card: m.card, zone: `t${m.to}` })));
      const next = Math.min(state.cols.length, state.stock.length); const [de, en] = { 10: ['Zehn', 'ten'], 7: ['Sieben', 'seven'], 3: ['Drei', 'three'] }[next] || [next, next];
      if (canDeal(state)) list.push({ id: 'geben', zone: 'stapel', title: { de: `${de} neue Karten geben`, en: `Deal ${en} new cards` } });
      if (state.log.length) list.push({ id: 'zurueck', label: { de: 'Zurück', en: 'Undo' }, tone: 'blue', quiet: true, undo: true });
      if (state.log.length) list.push({ id: 'neu', label: { de: 'Von vorn', en: 'Restart' }, tone: 'muted', quiet: true, confirm: { de: 'Alle Karten liegen dann wieder wie am Anfang. Deine Züge zählen weiter.', en: 'All cards go back to where they started. Your moves keep counting.' } });
      list.push({ id: 'aufgeben', label: { de: 'Aufgeben', en: 'Give up' }, tone: 'muted', quiet: true, confirm: { de: 'Die Partie endet und zählt als verloren.', en: 'The game ends and counts as lost.' } });
      return list;
    },

    apply(state, seat, id, ctx) {
      if (id === 'folge') { clear(state, finished(state), 'f', ctx); return; }
      if (id === 'aufgeben') { state.over = true; return; }
      state.moves += 1; if (id === 'zurueck' || id === 'neu') state.back += 1;
      if (id.startsWith('ab')) clear(state, +id.slice(2), 'a', ctx);
      else if (id === 'zurueck') { undo(state); ctx.emit({ type: 'sound', name: 'undo' }); }
      else if (id === 'neu') { lay(state, state.start); ctx.emit({ type: 'deal' }); } else if (id === 'geben') { let n = 0; for (const col of state.cols) if (state.stock.length) { col.up.push(state.stock.pop()); n += 1; } state.log.push(['g', n]); ctx.emit({ type: 'deal' }); } else if (carry(state, moves(state).find((m) => idOf(m) === id))) ctx.emit({ type: 'flip' });
    },

    explain(state, seat, id) {
      if (id === 'geben') return { de: 'auf dem Tisch ist nichts mehr zu ordnen', en: 'there is nothing left to tidy up' };
      if (id === 'aufgeben') return moves(state).length ? { de: 'ich finde hier keinen Weg mehr zum Gewinn', en: 'I cannot find a way to win any more' } : { de: 'hier ist kein Zug mehr möglich', en: 'no move is possible here' };
      if (id === 'zurueck') { const k = state.art ? wayBack(state) : 1; return k > 1 ? { de: `nach ${k} Zügen zurück gibt es wieder einen Weg zum Gewinn`, en: `${k} moves back there is a way to win again` } : { de: 'von hier aus komme ich nicht weiter', en: 'I cannot get any further from here' }; }
      if (id === 'neu') return { de: 'das ist kürzer, als alles einzeln zurückzunehmen', en: 'that is quicker than undoing move by move' };
      if (id.startsWith('ab')) return { de: 'die Folge ist fertig und kann weg', en: 'the sequence is complete and can go' };
      const m = moves(state).find((x) => idOf(x) === id); if (!m) return null;
      const col = state.cols[m.from]; const under = last(state.cols[m.to].up);
      const goal = under ? { de: `auf ${kit.cardName(under).de}`, en: `onto the ${kit.cardName(under).en}` } : { de: 'in die leere Reihe', en: 'to the empty column' };
      if (m.i === 0 && col.down.length) return { de: `${goal.de}, das deckt eine Karte auf`, en: `${goal.en}, that turns up a card` };
      if (m.i === 0) return { de: `${goal.de}, das macht eine Reihe frei`, en: `${goal.en}, that clears a column` };
      return goal;
    },

    view(state) {
      const hidden = hiddenLeft(state); const s = score(state); const waits = state.stock.length > 0 && !canDeal(state); const all = runs(state); const { open, hand, mixed } = R(state); const n = state.cols.length; const wild = scorpion(state); const some = moves(state).length > 0;
      let prompt;
      if (state.won) prompt = all === 8 ? { de: 'Alle acht Folgen sind fertig!', en: 'All eight sequences are complete!' } : { de: 'Alle vier Folgen sind fertig!', en: 'All four sequences are complete!' };
      else if (finished(state) >= 0) prompt = hand ? { de: 'Eine ganze Folge! Tipp den König an, dann geht sie weg.', en: 'A complete sequence! Tap the king to take it off.' } : { de: 'Eine ganze Folge!', en: 'A complete sequence!' };
      else if (!some && !state.stock.length) prompt = state.log.length ? { de: 'Kein Zug mehr möglich. Nimm Züge zurück oder fang von vorn an.', en: 'No moves left. Undo some or restart.' } : { de: 'Kein Zug mehr möglich. Im Menü gibt es eine neue Partie.', en: 'No moves left. The menu has a new game.' };
      else if (!some && canDeal(state)) prompt = { de: 'Hier passt nichts mehr. Tipp auf den Stapel für neue Karten.', en: 'Nothing fits any more. Tap the stock for new cards.' };
      else if (waits) prompt = { de: 'Neue Karten gibt es erst, wenn keine Reihe leer ist', en: 'New cards only come when no column is empty' };
      else prompt = hidden ? open ? { de: hidden === 1 ? 'Eine Karte ist noch nicht frei' : `${hidden} Karten sind noch nicht frei`, en: hidden === 1 ? 'One card is not free yet' : `${hidden} cards are not free yet` } : { de: hidden === 1 ? 'Noch eine Karte verdeckt' : `Noch ${hidden} Karten verdeckt`, en: hidden === 1 ? 'One card still face down' : `${hidden} cards still face down` } : open || wild ? { de: `${state.done.length} von ${all} Folgen fertig`, en: `${state.done.length} of ${all} sequences complete` } : { de: 'Alle Karten liegen offen', en: 'All cards are face up' };
      const zones = [
        { id: 'fertig', kind: 'row', home: true, at: [0, 0, 'right'], wide: [n + 0.6, 1.1, 'down'], empty: { text: 'K' }, label: { de: 'Fertige Folgen', en: 'Finished sequences' }, cards: state.done.map((run) => kit.show(run[0])) },
        { id: 'stapel', kind: 'stack', at: [n - 1, 0], wide: [n + 0.6, 0], empty: {}, label: { de: 'Stapel', en: 'Stock' }, count: state.stock.length, badge: `${Math.ceil(state.stock.length / n)}×`, cards: state.stock.length ? kit.hide(1, 'st') : [] },
        ...state.cols.map((c, k) => ({ id: `t${k}`, kind: 'column', at: [k, 1.14], wide: [k, 0], empty: wild && !R(state).any ? { text: 'K' } : {}, label: { de: `Reihe ${k + 1}`, en: `Column ${k + 1}` }, cards: [...(open ? c.down.map((id) => kit.show(id, { dim: true })) : kit.hide(c.down.length, `v${k}-`)), ...c.up.map((id) => kit.show(id, { from: 'stapel' }))] })),
      ];
      const tip = wild ? { de: 'Jede offene Karte darf wandern, mit allem, was auf ihr liegt. Sie passt nur auf die nächsthöhere Karte derselben Farbe.', en: 'Any face-up card may move, with everything on top of it. It only fits on the next higher card of the same suit.' }
        : state.suits === 1 ? { de: 'Leg Karten absteigend aufeinander, bis eine Reihe vom König bis zum Ass fertig ist. Antippen genügt.', en: 'Build downwards until a column runs from king to ace. A tap is enough.' }
          : mixed === 'egal' ? { de: 'Jede absteigende Folge darf zusammen wandern. Fertig ist sie aber nur in einer Farbe.', en: 'Any descending run may move together. But only a single suit makes a finished sequence.' }
            : mixed ? { de: 'Zusammen wandern Folgen, die ganz rot oder ganz schwarz sind. Fertig ist eine nur in einer Farbe.', en: 'Runs that are all red or all black move together. Only a single suit makes a finished sequence.' }
              : { de: 'Zusammen bewegen kannst du nur Karten derselben Farbe. Bau möglichst farbrein.', en: 'You can only move cards of the same suit together. Try to keep suits pure.' };
      return {
        phase: state.over ? 'ende' : 'spiel', board: { cols: n, wide: n + 2.1, dock: [n + 0.2, 1.85], source: 'stapel', ...((state.art || state.rules) && !state.over ? { why: reasons(state) } : {}) }, dealer: null, prompt,
        tip: state.moves < 2 && !state.over ? tip : null,
        seats: [{ cards: 0 }], zones,
        facts: [{ label: { de: 'Folgen', en: 'Sequences' }, value: { de: `${state.done.length} von ${all}`, en: `${state.done.length} of ${all}` } }, { label: { de: 'Punkte', en: 'Points' }, value: String(s.total) }, { label: { de: 'Züge', en: 'Moves' }, value: String(state.moves) }],
      };
    },

    result(state) {
      if (!state.over) return null;
      const pure = state.won && !state.art && !R(state).mixed;
      const feats = state.won ? [state.back === 0 && 'glatt', pure && state.suits > 1 && 'zwei', pure && state.suits > 2 && 'vier', pure && state.moves <= 125 && 'flink', scorpion(state) && 'skorpion'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      const s = score(state); const n = state.done.length; const pay = scorpion(state) ? 35 : Math.round({ 1: 20, 2: 45, 4: 90 }[state.suits] * (state.art ? 0.6 : 1) * (R(state).mixed ? 0.6 : 1));
      const why = scorpion(state) ? { de: 'Skorpion', en: 'Scorpion' } : { de: `${state.suits === 2 ? 'Zwei' : 'Vier'} Farben${R(state).mixed ? ', gelockert' : ''}`, en: `${state.suits === 2 ? 'Two' : 'Four'} suits${R(state).mixed ? ', relaxed' : ''}` };
      return {
        points: [s.total], winners: state.won ? [0] : [], pay: state.won ? pay : 0,
        title: state.won ? { de: `Alle Folgen fertig in ${state.moves} Zügen`, en: `All sequences complete in ${state.moves} moves` } : { de: 'Aufgegeben', en: 'Given up' },
        lines: [
          { label: { de: n === 1 ? 'Eine fertige Folge' : `${n} fertige Folgen`, en: n === 1 ? 'One finished sequence' : `${n} finished sequences` }, value: String(s.runs) },
          ...(state.won ? [{ label: { de: 'Wenige Züge', en: 'Few moves' }, value: `+${s.quick}` }] : []),
          ...(s.times > 1 ? [{ label: why, value: `× ${String(s.times).replace('.', ',')}` }] : []),
        ],
        total: String(s.total), ...(feats.length ? { feats: [feats] } : {}),
        notes: !state.won && state.sure ? [{ de: 'Dieses Spiel war lösbar. Beim nächsten Mal klappt es bestimmt.', en: 'This deal could be solved. You will get the next one.' }] : [],
      };
    },

    /** Es gibt keinen Gegner, dem es schadet: Der Tippgeber darf die Karten kennen, damit er nicht in Sackgassen führt. */
    determinize: (state) => kit.clone(state),
  };
};
