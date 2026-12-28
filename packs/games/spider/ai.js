/*
 * Tippgeber für Spider: Suche mit begrenzter Breite. Bewertet wird, wie geordnet der
 * Tisch ist. Lässt sich nichts mehr verbessern, wird gegeben; vorher werden leere
 * Reihen gefüllt. Reihen werden beim Rechnen geteilt und nur bei Änderungen kopiert.
 *
 * Mit nur einem Kartenspiel (kleines Spider, Skorpion) findet der Löser aus game.js meist einen ganzen
 * Weg. Dann bleibt der Tipp dabei, solange du ihm folgst, und weiß auch, wie weit es zurückgeht.
 */
export default () => {
  const VALUE = Object.fromEntries('A23456789TJQK'.split('').map((r, i) => [r, i + 1]));
  const SUIT = { S: 0, H: 1, C: 2, D: 3 };             // ungerade sind die roten
  const num = (id) => SUIT[id[0]] * 16 + VALUE[id[1]];
  const v = (c) => c & 15;

  let mixed = null;           // Hausregel: Diese gemischten Folgen dürfen auch wandern
  /** Dürfen a und die Karte b auf ihr zusammen wandern? */
  const linked = (a, b) => a === b + 1 || (!!mixed && v(a) === v(b) + 1 && (mixed === 'egal' || !((a ^ b) & 16)));

  /** Reihe mit gemerkter Bewertung: { d, u, start, pure, worth, key }. Ab start darf gezogen werden, ab pure ist es eine Farbe. */
  function column(d, u) {
    let pure = u.length - 1; while (pure > 0 && u[pure - 1] === u[pure] + 1) pure -= 1;
    let start = pure; if (mixed) while (start > 0 && linked(u[start - 1], u[start])) start -= 1;
    let worth = d.length ? -14 * d.length + (d.length < 3 ? 6 : 0) : 0;
    if (!u.length) return { d, u, start: 0, pure: 0, worth: 34, key: '-' };
    for (let i = 1; i < u.length; i++) worth += u[i - 1] === u[i] + 1 ? 7 + (i >= start ? 1 : 0) : v(u[i - 1]) === v(u[i]) + 1 ? (mixed && linked(u[i - 1], u[i]) ? 4 : 2) : -7;
    if (!d.length && v(u[0]) === 13) worth += 8;
    return { d, u, start, pure, worth, key: `${d.length}:${u.join(',')}` };
  }
  const total = (cols, done) => { let n = done * 260; for (const c of cols) n += c.worth; return n; };
  const keyOf = (cols) => cols.map((c) => c.key).sort().join('|');

  function step(node, from, i, to) {
    const a = node.cols[from]; const b = node.cols[to]; const cards = a.u.slice(i); let u = a.u.slice(0, i); let { d } = a;
    if (!u.length && d.length) { u = [d[d.length - 1]]; d = d.slice(0, -1); }
    let bu = b.u.concat(cards); let bd = b.d; let { done } = node; let col = column(bd, bu);
    if (bu.length - col.pure >= 13 && v(bu[bu.length - 1]) === 1) { bu = bu.slice(0, -13); done += 1; if (!bu.length && bd.length) { bu = [bd[bd.length - 1]]; bd = bd.slice(0, -1); } col = column(bd, bu); }
    const cols = node.cols.slice(); cols[from] = column(d, u); cols[to] = col;
    return { cols, done, score: total(cols, done), first: node.first || `${from}.${i}>${to}`, depth: node.depth + 1 };
  }
  function* next(node) {
    let freeUsed = false; const { cols } = node;
    for (let from = 0; from < cols.length; from++) {
      const a = cols[from]; if (!a.u.length) continue;
      for (let i = a.start; i < a.u.length; i++) {
        freeUsed = false;
        for (let to = 0; to < cols.length; to++) {
          if (to === from) continue; const b = cols[to];
          if (!b.u.length) { if (freeUsed || (i === 0 && !a.d.length)) continue; freeUsed = true; } else if (v(b.u[b.u.length - 1]) !== v(a.u[i]) + 1) continue;
          yield step(node, from, i, to);
        }
      }
    }
  }

  let plan = null;            // { key: Stellung, steps: die restlichen Züge ab dort }
  const lost = new Set();     // Stellungen, aus denen kein Weg herausführte. Sonst ginge es immer hin und zurück
  const place = (s) => JSON.stringify([s.cols, s.stock.length, s.done.length]);
  /** Spielweisen mit einem Kartenspiel: der nächste Schritt auf einem ganzen Weg, sonst null. */
  function known(state, game, level) {
    const key = place(state); const end = performance.now() + (level > 2 ? 500 : 100);
    if (plan?.key !== key) { plan = null; for (const wide of [state.wide || 12, 40, 150, 400]) { const steps = game.solve(state, wide); if (steps) { plan = { key, steps }; break; } if (level < 2 || performance.now() > end) break; } }
    if (!plan?.steps.length) return null;
    // Stellung nach diesem Schritt vormerken. Fertige Folgen sind dann schon weg, von selbst oder von Hand
    const [id, ...steps] = plan.steps; const ctx = { emit() {} }; const after = state; if (!game.legal(after, 0).some((a) => a.id === id)) { plan = null; return null; }
    game.apply(after, 0, id, ctx);
    for (;;) { const gone = game.auto(after)?.id || game.legal(after, 0).find((a) => a.id.startsWith('ab'))?.id; if (!gone || after.over) break; game.apply(after, 0, gone, ctx); }
    plan = { key: place(after), steps }; return id;
  }

  return {
    choose({ legal, sample, game, level = 3 }) {
      const has = (id) => legal.some((a) => a.id === id); const state = sample(); mixed = state.rules?.mixed || null;
      const ready = legal.find((a) => a.id.startsWith('ab')); if (ready) return ready.id;   // fertige Folge gleich weg, darunter liegt oft etwas Nützliches
      if (state.art) {
        const id = known(sample(), game, level); if (id && has(id)) return id;
        const far = has('zurueck') && (state.sure || state.back < 30) ? game.wayBack(state) : null;
        if (far) return far > 8 && far > state.log.length * 0.6 ? 'neu' : 'zurueck';
        if (state.art === 'skorpion') return legal.find((a) => a.card)?.id || (has('geben') ? 'geben' : 'aufgeben');   // kein Weg bekannt: weiterspielen, solange etwas geht
      }
      const root = { cols: state.cols.map((c) => column(c.down.map(num), c.up.map(num))), done: state.done.length, stock: state.stock.length, depth: 0, first: null }; root.score = total(root.cols, root.done);

      // Stellungen seit dem letzten Geben nicht wiederholen, sonst dreht man sich im Kreis
      const seen = new Set([keyOf(root.cols)]); const back = state; let top = root.score; let steps = 0;
      for (; steps < 120 && back.log.length && back.log.at(-1)[0] === 'm'; steps++) { game.apply(back, 0, 'zurueck', { emit() {} }); const cols = back.cols.map((c) => column(c.down.map(num), c.up.map(num))); seen.add(keyOf(cols)); top = Math.max(top, total(cols, root.done)); }

      const spot = `${root.stock}|`; const here = spot + keyOf(root.cols); const dealt = () => { const s = sample(); game.apply(s, 0, 'geben', { emit() {} }); return `${s.stock.length}|${keyOf(s.cols.map((c) => column(c.down.map(num), c.up.map(num))))}`; };
      const mayDeal = has('geben') && !(lost.size && lost.has(dealt()));
      const wide = level > 2 ? 70 : 25; const deep = 26; const end = performance.now() + (level > 2 ? 350 : 80);
      let best = root; let beam = [root];
      for (let d = 0; d < deep && beam.length && performance.now() < end; d++) {
        const all = [];
        for (const node of beam) for (const n of next(node)) { const k = keyOf(n.cols); if (seen.has(k) || (lost.size && lost.has(spot + k))) continue; seen.add(k); all.push(n); if (n.score > best.score) best = n; }
        all.sort((a, b) => b.score - a.score); beam = all.slice(0, wide);
      }
      // Nur was besser ist als alles seit dem letzten Geben, lohnt sich. Sonst sortiert man ewig hin und her.
      if (best.score > top && has(best.first)) return best.first;
      // Vor dem Geben leere Reihen füllen, möglichst ohne Schaden
      const free = root.cols.findIndex((c) => !c.u.length); if (mayDeal && (free < 0 || !state.rules?.holes)) return 'geben';
      if (free >= 0 && legal.some((a) => a.zone === `t${free}`) && (sample().stock.length > 0)) {
        let pick = null; for (const n of next(root)) { const to = Number(n.first.split('>')[1]); if (root.cols[to].u.length) continue; if (!pick || n.score > pick.score) pick = n; }
        if (pick && has(pick.first) && (!mayDeal || pick.score > root.score - 34)) return pick.first;   // darf man trotzdem geben, lohnt sich das Füllen nur ohne Schaden
      }
      if (mayDeal) return 'geben';
      // Nichts wird besser: irgendein neuer Zug, sonst zurück. Hilft auch das nach vielen Versuchen nicht, ist Schluss
      const any = steps < 40 && [...next(root)].filter((n) => { const k = keyOf(n.cols); return !seen.has(k) && !lost.has(spot + k); }).sort((a, b) => b.score - a.score)[0];
      if (any && has(any.first)) return any.first;
      lost.add(here); return has('zurueck') && lost.size < 60 ? 'zurueck' : 'aufgeben';
    },
  };
};
