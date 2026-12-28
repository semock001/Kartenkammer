/*
 * Canasta. Klassisch mit 108 Karten: zu viert in zwei Teams, zu zweit und zu dritt jeder für sich, zu sechst mit drei
 * Kartenspielen in Teams. Dazu größere Spielweisen (ARTEN): Samba und Bolivia mit Folgen, Hand and Foot mit zwei Blättern.
 *
 * state.phase:  ziehen → vom Stapel ziehen oder das Paket (den ganzen Ablagestapel) nehmen
 *               spielen → auslegen, anlegen, abwerfen
 *               frage → state.frage nennt die Partner, die noch sagen müssen, ob seat Schluss machen darf
 *               ende
 * state.melds[team][schlüssel] = Karten dieser Auslage. Der Schlüssel ist der Wert (K), bei mehreren Reihen eines Werts mit
 * Nummer (K2). W sind lauter Joker und Zweien, fH, fH2 … sind Folgen in Herz, die niedrigste Karte zuerst.
 * state.reds[team]: rote Dreien. state.known[sitz]: Karten, die alle kennen, weil sie im Paket lagen.
 * state.foot[sitz]: der noch nicht aufgenommene Fuß, den auch sein Besitzer nicht kennt. state.rules: siehe BASE.
 *
 * lay() ist das Herzstück: Es sagt, ob eine Auswahl ausliegen darf und welche Karte wohin gehört.
 */
export default (kit) => {
  const { show, hide } = kit;
  const RANKS = 'AKQJT987654';                                      // so liegen die Auslagen nebeneinander
  const RUN = '456789TJQKA';                                        // Reihenfolge in einer Folge
  const BRAKE = 1500;                                              // Notbremse: so viele Schritte hat keine echte Runde
  const HAND = '3456789TJQKA2X';                                   // so liegt die Hand
  const isJoker = (c) => c[0] === 'X'; const isWild = (c) => c[0] === 'X' || c[1] === '2'; const isRed = (c) => c[1] === '3' && (c[0] === 'H' || c[0] === 'D'); const isBlack = (c) => c[1] === '3' && !isRed(c);
  const rankOf = (c) => (isWild(c) ? 'W' : c[1]);
  const VALUE = { X: 50, 2: 20, A: 20, K: 10, Q: 10, J: 10, T: 10, 9: 10, 8: 10, 7: 5, 6: 5, 5: 5, 4: 5, 3: 5 };
  const value = (c) => VALUE[isJoker(c) ? 'X' : c[1]]; const worth = (cards) => kit.sum(cards, value);
  const NAME = {
    4: ['Vieren', 'fours'], 5: ['Fünfen', 'fives'], 6: ['Sechsen', 'sixes'], 7: ['Siebenen', 'sevens'], 8: ['Achten', 'eights'], 9: ['Neunen', 'nines'], T: ['Zehnen', 'tens'],
    J: ['Buben', 'jacks'], Q: ['Damen', 'queens'], K: ['Könige', 'kings'], A: ['Asse', 'aces'], 3: ['schwarze Dreien', 'black threes'], W: ['Joker', 'wild cards'],
  };
  const SUIT = { C: ['Kreuz-Folge', 'run of clubs'], S: ['Pik-Folge', 'run of spades'], H: ['Herz-Folge', 'run of hearts'], D: ['Karo-Folge', 'run of diamonds'] };
  const dative = (name) => (name.endsWith('n') ? name : `${name}n`);          // „zu den Assen“, „zu den Buben“
  const isRun = (key) => key[0] === 'f'; const at = (c) => RUN.indexOf(c[1]);
  const s = (i) => `{s${i}}`;
  const order = (c) => HAND.indexOf(isJoker(c) ? 'X' : c[1]) * 8 + 'CSHD'.indexOf(c[0]);
  const sorted = (hand) => hand.slice().sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1));
  const bySuit = (hand) => hand.slice().sort((a, b) => (isWild(a) || a[1] === '3') - (isWild(b) || b[1] === '3') || (isWild(a) || a[1] === '3' ? order(a) - order(b) : 'CSHD'.indexOf(a[0]) - 'CSHD'.indexOf(b[0]) || at(a) - at(b)) || (a < b ? -1 : 1));
  const drop = (list, cards) => list.filter((c) => !cards.includes(c));
  const wilds = (cards) => cards.filter(isWild).length;
  const top = (state) => state.pile.at(-1);

  /* ------------------------------------------------------------ Spielweisen */
  const STUFEN = [[0, 50], [1500, 90], [3000, 120]]; const LANG = [...STUFEN, [7000, 150]];
  /** Alle Schalter mit den klassischen Werten. Sie gelten auch für alte Spielstände, denen neue Felder fehlen. */
  const BASE = {
    art: 'klassisch', goals: 1, draw: 1, gefroren: false, fertig: false, joker: 0, dreien: false,
    stufen: STUFEN, fest: 0, gross: 0, erst: false,                 // Mindestpunkte nach Punktestand oder fest, ab gross nur mit Canasta, erst: eine Reihe ohne Joker muss dabei sein
    folgen: 0, wild: 3, mehr: false, zu: false,                     // Punkte für sieben in Folge, Joker je Reihe, mehrere Reihen je Wert, nach sieben Karten ist Schluss
    misch: true, nimm: 0,                                           // Paket mit einer Karte und einem Joker, nur die obersten Karten (0: alle)
    echt: 0, gemischt: 0, folge: 0, abwurf: false, fragen: '',      // was zum Schlussmachen dazugehört, zum Schluss abwerfen, Partner fragen (darf, muss)
    aus: 100, verdeckt: 200, ab: 4, satz: null, schwarz: 0, offen: 0, zweien: 0,   // ab so vielen roten Dreien zählt jede 200, satz: [Anzahl, Punkte] für alle zusammen, Minus je schwarzer Drei, für eine angefangene Joker-Reihe
    fuss: false, solo: false,                                       // zwei Blätter je Person, zu dritt einer gegen zwei
  };
  const SAMBA = { packs: 3, cards: 15, goals: 2, draw: 2, fertig: true, misch: false, folgen: 1500, wild: 2, mehr: true, aus: 200, dreien: 2, ab: 99, satz: [6, 1000], stufen: LANG };
  const ARTEN = {
    klassisch: {}, samba: SAMBA, bolivia: { ...SAMBA, wild: 3, joker: 2500, gefroren: true, folge: 1, schwarz: 100 },
    brasil: { joker: 2000, offen: 1000, fertig: true, gross: 7000, stufen: [...STUFEN, [5000, 150]] }, uruguay: { joker: 2000, gefroren: true },
    italien: { packs: 3, cards: 15, goals: 2, draw: 2, gefroren: true, fertig: true, misch: false, mehr: true, joker: 2000, zweien: 3000, aus: 300, verdeckt: 300, turm: true, stufen: [...STUFEN, [5000, 160], [7500, 180], [10000, 200]] },
    handfuss: { cards: 11, goals: 2, draw: 2, gefroren: true, misch: false, nimm: 7, mehr: true, zu: true, echt: 1, gemischt: 1, ab: 99, fuss: true, fragen: 'muss' },
  };
  const JE = [50, 90, 120, 150];                                    // Mindestpunkte je Runde
  /** Regeln dieser Runde aus Spielweise, Hausregeln und Spielerzahl. */
  function regeln(o, n, ctx) {
    const art = ARTEN[o.art] ? o.art : 'klassisch'; const a = ARTEN[art]; const { packs, cards, turm, ...rest } = a; const viele = n === 6;
    const r = {
      ...BASE, ...(viele && art === 'klassisch' ? { ab: 5, stufen: LANG } : {}), ...rest, art, goals: o.schluss || a.goals || (n === 2 || viele ? 2 : 1), draw: o.ziehen || a.draw || (n === 4 || viele ? 1 : 2),
      gefroren: !!(o.gefroren || a.gefroren), fertig: !!(o.fertig || a.fertig), joker: o.joker || a.joker || 0, dreien: a.dreien || !!o.dreien, wild: o.wilde || a.wild || 3, zu: !!(o.zu || a.zu), misch: a.misch !== false && !o.griff,
      nimm: o.nimm === 'alles' ? 0 : o.nimm || a.nimm || 0, echt: o.echt ? Math.max(1, a.echt || 0) : a.echt || 0, abwurf: !!o.abwurf, schwarz: o.schwarz || a.schwarz || 0, offen: o.offen ? 1000 : a.offen || 0, erst: !!o.erst, solo: n === 3 && o.dritt === 'solo',
      fragen: o.fragen === 'nein' ? '' : o.fragen || a.fragen || '',
    };
    const je = JE[Math.min(ctx.round || 1, 4) - 1]; if (o.mindest === 'fest') r.fest = 50; else if (o.mindest === 'runde' || (art === 'handfuss' && !o.mindest)) r.fest = je; else if (o.mindest === 'hoch') { r.stufen = [[0, 125], [3000, 155], [5000, 180]]; r.gross = 0; } if (o.mindest && o.mindest !== 'hoch') r.gross = 0;
    if (r.zu) r.mehr = true;
    return { r, packs: a.fuss ? n + 1 : Math.max(viele ? 3 : 2, packs || 2), each: o.handkarten || (a.fuss ? cards : viele ? 13 : cards || { 2: 15, 3: 13, 4: 11 }[n]), turm };
  }
  const full = new WeakMap();
  const R = (state) => { let r = full.get(state.rules); if (!r) { r = { ...BASE, ...state.rules }; full.set(state.rules, r); } return r; };

  const done = (melds) => Object.keys(melds).filter((r) => melds[r].length >= 7);
  const pure = (cards) => !wilds(cards);
  /** Reichen diese Auslagen zum Schlussmachen? */
  function meets(rules, melds) {
    const list = done(melds); if (list.length < rules.goals) return false; if (!rules.echt && !rules.gemischt && !rules.folge) return true;
    return list.filter((k) => k !== 'W' && pure(melds[k])).length >= rules.echt && list.filter((k) => k !== 'W' && wilds(melds[k])).length >= rules.gemischt && list.filter(isRun).length >= rules.folge;
  }
  /** Was noch fehlt, als Text. */
  function lacks(rules, melds) {
    const list = done(melds); if (list.length < rules.goals) return rules.goals - list.length === 1 || rules.goals === 1 ? ['ein Canasta', 'a canasta'] : [`${rules.goals - list.length} Canastas`, `${rules.goals - list.length} canastas`];
    if (list.filter(isRun).length < rules.folge) return ['eine Folge aus sieben Karten', 'a run of seven']; return list.filter((k) => k !== 'W' && pure(melds[k])).length < rules.echt ? ['ein echtes Canasta', 'a natural canasta'] : ['ein gemischtes Canasta', 'a mixed canasta'];
  }
  const opened = (state, t) => Object.keys(state.melds[t]).length > 0;
  /** Ab diesem Stand muss die erste Auslage ein Canasta enthalten (brasilianisch). */
  const big = (state, t) => R(state).gross > 0 && !opened(state, t) && state.sum[t] >= R(state).gross;
  /** Punkte, die die erste Auslage eines Teams braucht. */
  const need = (state, t) => (opened(state, t) ? 0 : R(state).fest || (state.sum[t] < 0 || big(state, t) ? 15 : R(state).stufen.findLast(([from]) => state.sum[t] >= from)[1]));
  const mates = (state, t) => state.team.map((x, i) => (x === t ? i : -1)).filter((i) => i >= 0);
  const partners = (state, seat) => mates(state, state.team[seat]).filter((i) => i !== seat);
  const who = (state) => (state.phase === 'ende' ? null : state.phase === 'frage' ? state.frage[0] : state.turn);
  const hasFoot = (state, seat) => !!state.foot?.[seat];
  /** Darf seat Schluss machen, was den Partner angeht? */
  const allowed = (state, seat) => !R(state).fragen || !partners(state, seat).length || state.antwort === 'ja' || (state.antwort !== 'nein' && R(state).fragen === 'darf');
  const mayEnd = (state, seat, melds) => hasFoot(state, seat) || (meets(R(state), melds) && allowed(state, seat));
  /** Die angefangene Reihe eines Werts, sonst (wenn mehr als sieben Karten erlaubt sind) die fertige. */
  function groupOf(rules, own, r) { if (!rules.mehr) return own[r] ? r : null; const keys = Object.keys(own).filter((k) => k[0] === r); return keys.find((k) => own[k].length < 7) || (rules.zu ? null : keys[0]) || null; }
  const fresh = (melds, base) => { if (!melds[base]) return base; let n = 2; while (melds[base + n]) n += 1; return base + n; };
  /** Wie viele von n gleichen Karten dürfen ohne Joker ausliegen? */
  function fits(rules, own, r, n) {
    const k = groupOf(rules, own, r); if (!k) return n < 3 ? 0 : !rules.zu || n <= 7 || n > 9 ? n : 7; if (!rules.zu) return n;
    const room = 7 - own[k].length; return n <= room || n - room >= 3 ? n : room;
  }

  /* ------------------------------------------------------------ Folgen */
  /** Karten (eine Farbe, lückenlos), die an die Folge passen? */
  const joins = (run, line) => run.length + line.length <= 7 && run[0][0] === line[0][0] && (at(line[0]) === at(run.at(-1)) + 1 || at(line.at(-1)) === at(run[0]) - 1);
  const joined = (run, line) => (at(line[0]) > at(run[0]) ? [...run, ...line] : [...line, ...run]);
  const isLine = (line) => line.every((c, i) => !isWild(c) && c[1] !== '3' && c[0] === line[0][0] && (!i || at(c) === at(line[i - 1]) + 1));
  /** Verteilt Karten auf Folgen, bis der Rest gleiche Werte sind. Liefert { runs: { schlüssel: karten }, rest } oder null. */
  function arrange(rules, own, list, spare) {
    const open = Object.fromEntries(Object.keys(own).filter((k) => isRun(k) && own[k].length < 7).map((k) => [k, own[k]])); const line = list.slice().sort((a, b) => at(a) - at(b));
    if (line.length && isLine(line)) {   // genau ein Stück einer Folge gewählt
      const k = Object.keys(open).filter((x) => joins(open[x], line)).sort((a, b) => open[b].length - open[a].length)[0]; const g = line.length === 1 && groupOf(rules, own, line[0][1]);
      if (k && !(g && own[g].length < 7 && own[g].length > open[k].length)) return { runs: { [k]: joined(open[k], line) }, rest: [] }; if (line.length >= 3 && line.length <= 7) return { runs: { [fresh(own, `f${line[0][0]}`)]: line }, rest: [] };
    }
    const solve = (left, plan) => {
      const n = {}; for (const c of left) n[c[1]] = (n[c[1]] || 0) + 1; const home = (r) => r === '3' || !!groupOf(rules, own, r); const pairs = Object.keys(n).filter((r) => !home(r) && n[r] === 2);
      const c = left.find((x) => !home(x[1]) && n[x[1]] < 3 && !(n[x[1]] === 2 && spare)) || (pairs.length > spare && left.find((x) => pairs.includes(x[1]))); if (!c) return { plan, rest: left };
      const p = at(c); const have = (i) => left.find((x) => x[0] === c[0] && at(x) === i); const line = (a, b) => { const out = []; for (let i = a; i <= b; i++) { const x = have(i); if (!x) return null; out.push(x); } return out; };
      for (const k of Object.keys(plan)) { const run = plan[k]; if (run[0][0] !== c[0] || run.length > 6) continue; const add = p > at(run.at(-1)) ? line(at(run.at(-1)) + 1, p) : p < at(run[0]) ? line(p, at(run[0]) - 1) : null; if (!add || add.length + run.length > 7) continue; const x = solve(drop(left, add), { ...plan, [k]: joined(run, add) }); if (x) return x; }
      for (let len = 7; len >= 3; len--) for (let a = Math.max(0, p - len + 1); a <= p && a + len <= 11; a++) { const add = line(a, a + len - 1); if (!add) continue; const x = solve(drop(left, add), { ...plan, [fresh({ ...own, ...plan }, `f${c[0]}`)]: add }); if (x) return x; }
      return null;
    };
    const x = solve(list, open); if (!x) return null; const runs = {}; for (const k of Object.keys(x.plan)) if (x.plan[k] !== open[k]) runs[k] = x.plan[k]; return { runs, rest: x.rest };
  }
  /** Folgen, die in diesen Karten stecken: erst was an die eigenen passt, dann neue ab drei Karten. */
  function runsIn(cards, own = {}) {
    let left = cards.filter((c) => !isWild(c) && c[1] !== '3'); const out = []; const pull = (suit, i) => left.find((c) => c[0] === suit && at(c) === i);
    for (const k of Object.keys(own).filter((x) => isRun(x) && own[x].length < 7).sort((a, b) => own[b].length - own[a].length)) {
      let lo = at(own[k][0]); let hi = at(own[k].at(-1)); const add = []; for (let c = 1; c;) { c = hi - lo < 6 && (pull(own[k][0][0], hi + 1) || pull(own[k][0][0], lo - 1)); if (c) { add.push(c); left = drop(left, [c]); if (at(c) > hi) hi += 1; else lo -= 1; } } if (add.length) out.push({ key: k, cards: add });
    }
    for (const suit of 'CSHD') for (let i = 0; i < 11; i++) { const line = []; for (let c = pull(suit, i); c && line.length < 7; c = pull(suit, i + line.length)) line.push(c); if (line.length >= 3) { out.push({ key: null, cards: line }); left = drop(left, line); i -= 1; } }
    return out;
  }

  /* ------------------------------------------------------------ Auslegen */
  /**
   * Darf seat diese Handkarten zusammen auslegen? Gleiche Werte kommen zusammen, Joker und Zweien füllen auf. Gibt es Folgen,
   * gehört dorthin, was allein keinen Platz findet, und was für sich eine Folge ist.
   * to: Auslage, zu der die Karten sollen, sonst dahin, wo sie gebraucht werden. extra: Karten, die nicht aus der Hand kommen (Paket).
   * Liefert { ok, melds, points, rest } oder { why }.
   */
  function lay(state, seat, cards, { to = null, extra = [], more = 0 } = {}) {
    const rules = R(state); const t = state.team[seat]; const own = state.melds[t]; const all = [...extra, ...cards]; const groups = {}; const wild = []; let list = all.filter((c) => !isWild(c));
    for (const c of all) if (isWild(c)) wild.push(c);
    const next = { ...own }; const real = [];
    const rest = state.hands[seat].length - cards.length + more;
    if (rules.mehr && list.length && to) {
      if (isRun(to)) { const line = list.slice().sort((a, b) => at(a) - at(b)); if (wild.length || !own[to] || !isLine(line) || !joins(own[to], line)) return no('Das passt nicht an diese Folge', 'That does not fit this run'); next[to] = joined(own[to], line); list = []; } else if (list.some((c) => c[1] !== to[0])) return no('Das passt nicht zu dieser Reihe', 'That does not fit this meld');
    } else if (rules.folgen && list.length) { const x = arrange(rules, own, list, wild.length); if (!x) return no('Keine drei gleichen und keine Folge', 'Neither three of a kind nor a run'); Object.assign(next, x.runs); list = x.rest; }
    for (const c of list) (groups[c[1]] ||= []).push(c);
    for (const r of Object.keys(groups)) {
      let left = groups[r]; if (!rules.mehr || r === '3') { next[r] = [...(own[r] || []), ...left]; real.push(r); continue; }
      const k = to && to !== 'W' ? to : groupOf(rules, own, r); if (k && (to || own[k].length < 7 || !(left.length > 2 || (left.length === 2 && wild.length)))) { const some = rules.zu ? left.slice(0, 7 - own[k].length) : left; if (!some.length) return no('Diese Reihe ist fertig', 'This meld is complete'); next[k] = [...own[k], ...some]; real.push(k); left = drop(left, some); }
      while (left.length) { const some = rules.zu ? left.slice(0, 7) : left; const n = fresh(next, r); next[n] = some; real.push(n); left = drop(left, some); }
    }
    const free = wild.slice().sort((a, b) => value(a) - value(b)); const stuffed = (r) => wilds(next[r]) >= rules.wild || (rules.zu && next[r].length >= 7);
    const give = (r) => { next[r] = [free.shift(), ...next[r]]; }; const most = () => (rules.wild === 3 ? no('Höchstens drei Joker oder Zweien je Reihe', 'At most three wild cards in a meld') : no('Höchstens zwei Joker oder Zweien je Reihe', 'At most two wild cards in a meld'));
    if (to && to !== 'W' && free.length) { if (!next[to] || to === '3' || isRun(to)) return no('Dahin passen keine Joker', 'No wild cards there'); while (free.length) { if (rules.zu && next[to].length >= 7) return no('Eine Reihe hat höchstens sieben Karten', 'A meld holds seven cards at most'); if (stuffed(to)) return most(); give(to); } }
    for (const r of real) if (r !== '3' && next[r].length < 3) { if (next[r].length === 2 && free.length) give(r); else return rules.zu && own[r[0]] ? no('Eine Reihe hat höchstens sieben Karten, für eine neue brauchst du drei', 'A meld holds seven cards at most, and a new one needs three') : no('Für eine neue Reihe brauchst du drei Karten', 'A new meld needs three cards'); }
    if (free.length && !real.length && !to) {
      if (rules.joker && (own.W || free.length >= 3) && (own.W || []).length + free.length <= 7) next.W = [...(own.W || []), ...free.splice(0)];
      else { const open = Object.keys(own).filter((r) => r !== 'W' && r !== '3' && !isRun(r) && wilds(own[r]) + free.length <= rules.wild && (!rules.zu || own[r].length + free.length <= 7)); if (open.length !== 1) return no(open.length ? 'Tipp die Reihe an, zu der sie sollen' : 'Dafür ist nirgends Platz', open.length ? 'Tap the meld they should join' : 'There is no room for them'); while (free.length) give(open[0]); }
    }
    if (free.length && to === 'W') { if (!rules.joker || (own.W || []).length + free.length > 7) return no('Das geht nicht', 'Not possible'); next.W = [...(own.W || []), ...free.splice(0)]; }
    while (free.length) { const r = real.filter((x) => x !== '3' && !stuffed(x)).sort((a, b) => (next[b].length === 6) - (next[a].length === 6) || (next[b].length < 7) - (next[a].length < 7) || next[b].length - next[a].length)[0]; if (!r) return real.some((x) => x !== '3' && wilds(next[x]) < rules.wild) ? no('Eine Reihe hat höchstens sieben Karten', 'A meld holds seven cards at most') : most(); give(r); }
    const points = worth(all); const foot = hasFoot(state, seat); const may = foot || (meets(rules, next) && allowed(state, seat)); const ends = may && !foot && rest <= 1;
    if (groups[3] && (!ends || next[3].length < 3)) return no('Schwarze Dreien nur beim Schlussmachen, mindestens drei', 'Black threes only when going out, three at least');
    const min = need(state, t); const hidden = ends && rest === 0 && !state.laid[seat] && !rules.fuss;
    if (min && !hidden && big(state, t) && !done(next).length) return no('Ab 7000 Punkten braucht die erste Auslage ein Canasta', 'From 7000 points the first meld needs a canasta');
    if (points < min && !hidden) return no(`Erst ${min} Punkte, das sind ${points}`, `You need ${min} points, this is ${points}`);
    if (min && rules.erst && !hidden && !Object.keys(next).some((k) => k !== 'W' && next[k].length > 2 && !wilds(next[k]))) return no('Die erste Auslage braucht eine Reihe ohne Joker', 'The first meld needs one set without wild cards');
    if (rest < 2 && !may) {
      if (meets(rules, next)) return state.antwort === 'nein' ? no('Dein Partner möchte weiterspielen, behalte zwei Karten', 'Your partner wants to play on, so keep two cards') : no('Frag erst deinen Partner, ob du Schluss machen darfst', 'Ask your partner first whether you may go out');
      if (rules.goals === 1 && !rules.echt && !rules.folge) return rules.goals > done(next).length ? no('Zum Schlussmachen fehlt noch ein Canasta, behalte zwei Karten', 'You need a canasta to go out, so keep two cards') : no('Behalte zwei Karten', 'Keep two cards');
      const [de, en] = rules.goals === 2 && !rules.echt && !rules.gemischt && !rules.folge ? ['ein Canasta', 'a canasta'] : lacks(rules, next); return no(`Zum Schlussmachen ${/^\d/.test(de) ? 'fehlen' : 'fehlt'} noch ${de}, behalte zwei Karten`, `You need ${en} to go out, so keep two cards`);
    }
    if (rules.abwurf && ends && rest === 0) return no('Behalte eine Karte zum Abwerfen', 'Keep one card to discard');
    return { ok: true, melds: next, points, rest };
  }
  const no = (de, en) => ({ ok: false, why: { de, en } });

  /**
   * Sucht eine Auslage aus gleichen Werten, die mindestens min Punkte bringt, möglichst ohne Joker und mit wenig Karten.
   * base: Karten, die in jedem Fall dabei sind (beim Griff zum Paket). Liefert die Handkarten oder null.
   */
  function opening(hand, min, base = [], rules = BASE) {
    const sets = {}; for (const c of hand) if (!isWild(c) && !isBlack(c)) (sets[c[1]] ||= []).push(c);
    const spare = hand.filter(isWild).sort((a, b) => value(a) - value(b)); const fixed = worth(base); const key = base[0]?.[1]; const most = rules.wild;
    for (let w = 0; w <= Math.min(spare.length, 4); w++) for (const large of w ? [false, true] : [false]) {
      const use = (large ? spare.slice().reverse() : spare).slice(0, w); let points = fixed + worth(use); const take = []; let open = 0; let room = key ? most : 0;
      const groups = Object.keys(sets).filter((r) => r !== key).map((r) => ({ r, n: sets[r].length, v: worth(sets[r]) })); const whole = groups.filter((g) => g.n >= 3).sort((a, b) => b.v - a.v); const pairs = groups.filter((g) => g.n === 2).sort((a, b) => b.v - a.v);
      if (key && sets[key]) { take.push(...sets[key]); points += worth(sets[key]); }
      for (const g of whole) if (points < min || w > room) { take.push(...sets[g.r]); points += g.v; room += most; }
      for (const g of pairs) if (open < w && (points < min || w - open > room)) { take.push(...sets[g.r]); points += g.v; open += 1; room += most - 1; }
      if (points < min || w - open > room || (!take.length && !base.length) || (rules.erst && w && (w > open || !(key || whole.some((g) => take.includes(sets[g.r][0])))))) continue;
      for (const g of [...pairs, ...whole].reverse()) if (sets[g.r][0] && take.includes(sets[g.r][0]) && points - g.v >= min && w - open + (g.n > 2 ? 0 : 1) <= room - (g.n > 2 ? most : most - 1) && (base.length || take.length > g.n) && !rules.erst) { points -= g.v; room -= g.n > 2 ? most : most - 1; if (g.n < 3) open -= 1; for (const c of sets[g.r]) take.splice(take.indexOf(c), 1); }
      return [...take, ...use];
    }
    return null;
  }
  /** Erste Auslage samt Folgen. Ab 7000 Punkten brasilianisch: ein ganzes Canasta. */
  function first(state, seat, hand, min, base = []) {
    const rules = R(state); const t = state.team[seat];
    if (big(state, t)) {
      const spare = hand.filter(isWild).sort((a, b) => value(a) - value(b)); const list = [...RANKS].map((r) => ({ r, own: hand.filter((c) => c[1] === r && !isWild(c)), n: hand.filter((c) => c[1] === r && !isWild(c)).length + (base[0]?.[1] === r ? base.length : 0) })).filter((g) => g.n + Math.min(rules.wild, spare.length) >= 7).sort((a, b) => b.n - a.n)[0];
      return list ? [...list.own, ...spare.slice(0, Math.max(0, 7 - list.n))] : null;
    }
    let best = opening(hand, min, base, rules); if (!rules.folgen) return best; const lines = runsIn(hand).slice(0, 4).map((x) => x.cards); const cost = (x) => wilds(x) * 20 + x.length;
    for (let mask = 1; mask < 1 << lines.length; mask++) { const some = lines.filter((_, i) => mask >> i & 1).flat(); const left = min - worth(some); const y = left > 0 || base.length ? opening(drop(hand, some), Math.max(1, left), base, rules) : []; if (y && (!best || cost([...some, ...y]) < cost(best))) best = [...some, ...y]; }
    return best;
  }

  /** So viele Karten bekommt, wer das Paket nimmt. */
  const grab = (state) => (R(state).nimm ? Math.min(R(state).nimm, state.pile.length) : state.pile.length);
  /** Was passiert, wenn seat das Paket nimmt? { cards, plan } oder null, wenn es nicht geht. */
  function pickup(state, seat) {
    const card = top(state); if (!card || isWild(card) || isBlack(card) || isRed(card)) return null; const rules = R(state);
    const t = state.team[seat]; const own = state.melds[t]; const r = card[1]; const hand = state.hands[seat]; const same = hand.filter((c) => rankOf(c) === r); const more = grab(state) - 1;
    const ice = frozen(state, seat); const attempt = (cards, to) => { const plan = lay(state, seat, cards, { extra: [card], more, ...(to ? { to } : {}) }); return plan.ok ? { cards, plan } : null; };
    if (rules.mehr) {   // mehrere Reihen eines Werts und Folgen: Was bringt am meisten?
      const ways = []; if (!ice) for (const k of Object.keys(own)) if ((k[0] === r || isRun(k)) && (own[k].length < 7 || (!rules.fertig && !rules.zu))) ways.push(attempt([], k));
      const min = need(state, t); if (same.length >= 2) { if (min && worth([card, ...same]) < min) { const others = first(state, seat, drop(hand, same), min, [card, ...same]); ways.push(others && attempt([...same, ...others])); } else if (min && big(state, t)) { const x = first(state, seat, drop(hand, same), min, [card, ...same]); ways.push(x && attempt([...same, ...x])); } else for (const n of rules.zu ? [2, 1, 0, same.length] : [2, same.length]) ways.push(attempt(same.slice(0, n))); }
      if (!ice && rules.misch && same.length === 1 && !groupOf(rules, own, r)) { const w = hand.filter(isWild).sort((a, b) => value(a) - value(b))[0]; if (w) ways.push(attempt([same[0], w])); }
      const gain = (x) => (done(x.plan.melds).length - done(own).length) * 1000 + Math.max(...Object.keys(x.plan.melds).filter((k) => x.plan.melds[k] !== own[k]).map((k) => x.plan.melds[k].length * (isRun(k) ? 12 : 10))) - x.cards.length; return ways.filter(Boolean).sort((a, b) => gain(b) - gain(a))[0] || null;
    }
    if (own[r] && !ice && !(rules.fertig && own[r].length >= 7)) { const x = attempt([]); if (x) return x; }
    if (rules.fertig && own[r]?.length >= 7) return null;
    if (same.length >= 2) {
      const pair = same.slice(0, 2); const min = need(state, t); if (!min) return attempt(pair);
      if (worth([card, ...pair]) >= min && !big(state, t)) return attempt(pair);
      const others = first(state, seat, drop(hand, same), min, [card, ...same]); const x = others && attempt([...same, ...others]); if (x) return x;
      return null;
    }
    if (!ice && rules.misch && same.length === 1 && !own[r]) { const w = hand.filter(isWild).sort((a, b) => value(a) - value(b))[0]; if (w) return attempt([same[0], w]); }
    return null;
  }
  /** Gefroren heißt: nur mit zwei passenden Karten aus der Hand. Vor der ersten Auslage gilt das immer. */
  const frozen = (state, seat) => R(state).gefroren || state.pile.some((c) => isWild(c) || isRed(c)) || (seat >= 0 && !opened(state, state.team[seat]));

  /** Was könnte man jetzt ohne Joker auslegen? Vor der ersten Auslage: das Nötigste, notfalls mit Jokern. */
  function ready(state, seat) {
    const hand = state.hands[seat]; const t = state.team[seat]; const min = need(state, t); const own = state.melds[t]; const rules = R(state);
    if (min) { const cards = first(state, seat, hand, min); return cards && lay(state, seat, cards).ok ? cards : whole(state, seat); }
    const all = whole(state, seat); if (all) return all; const runs = rules.folgen ? runsIn(hand, own).map((x) => x.cards) : []; const used = runs.flat();
    const sets = {}; for (const c of hand) if (!isWild(c) && !isBlack(c) && !used.includes(c)) (sets[c[1]] ||= []).push(c);
    if (rules.mehr) { const parts = [...runs, ...Object.keys(sets).map((r) => sets[r].slice(0, fits(rules, own, r, sets[r].length))).filter((x) => x.length)]; while (parts.length) { const cards = parts.flat(); if (lay(state, seat, cards).ok) return cards; const last = parts.pop(); if (last.length > 1 && groupOf(rules, own, last[0][1])) parts.push(last.slice(0, -1)); } return null; }
    let cards = Object.keys(sets).filter((r) => own[r] || sets[r].length >= 3).flatMap((r) => sets[r]);
    while (cards.length && !lay(state, seat, cards).ok) { const r = cards.at(-1)[1]; const last = cards.filter((c) => c[1] === r); cards = own[r] ? cards.slice(0, -1) : drop(cards, last); }
    return cards.length ? cards : null;
  }
  /** Lässt sich die ganze Hand (bis auf höchstens eine Karte) auslegen und damit Schluss machen oder der Fuß holen? */
  function whole(state, seat) {
    const hand = state.hands[seat]; if (hand.length > 14) return null;
    for (const left of [null, ...sorted(hand)]) { const cards = left ? drop(hand, [left]) : hand; if (!cards.length) continue; const x = lay(state, seat, cards); if (x.ok && x.rest <= 1) return cards; }
    return null;
  }
  /** Könnte seat jetzt Schluss machen, wenn der Partner Ja sagt? */
  const canAsk = (state, seat) => !!R(state).fragen && state.phase === 'spielen' && !state.antwort && !hasFoot(state, seat) && partners(state, seat).length > 0 && state.hands[seat].length > 1 && !!whole({ ...state, antwort: 'ja' }, seat);

  /** Karte antippen. Passt eine andere Karte nicht zu den bisher gewählten, beginnt eine neue Auswahl. Was schon ausliegen könnte und Joker bleiben gewählt. */
  function tap(state, seat, card, keep) {
    const { pick } = state; if (pick.includes(card)) { state.pick = drop(pick, [card]); return; } if (keep || isWild(card)) { state.pick = [...pick, card]; return; }
    const rules = R(state); const own = state.melds[state.team[seat]]; const wild = (rules.mehr ? state.hands[seat] : pick).some(isWild); const size = {}; for (const c of pick) if (!isWild(c)) size[c[1]] = (size[c[1]] || 0) + 1;
    const lines = rules.folgen ? runsIn(pick, own).flatMap((x) => x.cards) : []; const near = (c) => rules.folgen && (lines.includes(c) || (c[0] === card[0] && c[1] !== '3' && card[1] !== '3' && Math.abs(at(c) - at(card)) < 7));   // könnte noch eine Folge werden
    state.pick = [...pick.filter((c) => isWild(c) || c[1] === card[1] || groupOf(rules, own, c[1]) || size[c[1]] >= 3 || (wild && size[c[1]] === 2) || near(c)), card];
  }

  /* ------------------------------------------------------------ Ablauf */
  function finish(state, seat, ctx) {
    state.phase = 'ende'; state.pick = []; state.winner = seat; if (seat === null) return;
    state.hidden = !state.laid[seat] && !R(state).fuss; ctx.emit({ type: 'say', sound: 'done', seat, text: state.hidden ? { de: 'Verdeckt fertig!', en: 'Out in one go!' } : { de: 'Fertig!', en: 'Out!' } });
  }
  function follow(state, ctx) {
    state.laid = state.laid.map((x, i) => x || (i === state.turn && state.busy)); state.busy = false; state.turn = (state.turn + 1) % state.hands.length; state.phase = 'ziehen'; state.pick = []; state.neu = []; state.turns += 1; if (state.antwort) state.antwort = null;
    if (!state.stock.length && !pickup(state, state.turn)) { state.dry = true; finish(state, null, ctx); }
  }
  /** Zieht Karten. Rote Dreien liegen sofort aus und werden ersetzt. */
  function draw(state, seat, n, ctx) {
    while (n > 0 && state.stock.length) {
      const c = state.stock.pop(); if (isRed(c)) { state.reds[state.team[seat]].push(c); ctx.emit({ type: 'bonus', seat, sound: 'coin', text: { de: 'Rote Drei', en: 'Red three' } }); continue; }
      state.hands[seat].push(c); state.neu.push(c); n -= 1;
    }
    return n;
  }
  /** Die Hand ist leer: Jetzt kommt der Fuß auf die Hand. */
  function takeFoot(state, seat, ctx) {
    const foot = state.foot[seat]; const reds = foot.filter(isRed); state.foot[seat] = null; state.hands[seat] = drop(foot, reds); state.reds[state.team[seat]].push(...reds);
    ctx.emit({ type: 'say', seat, sound: 'take', text: { de: 'Jetzt der Fuß!', en: 'Now the foot!' } }); if (reds.length) draw(state, seat, reds.length, ctx); state.hands[seat] = sorted(state.hands[seat]); state.neu = [];
  }
  /** Nach dem Auslegen: Ist die Hand leer, kommt der Fuß, oder die Runde ist aus. */
  function emptied(state, seat, ctx) { if (state.hands[seat].length) return; if (hasFoot(state, seat)) takeFoot(state, seat, ctx); else finish(state, seat, ctx); }
  function spread(state, seat, plan, cards, ctx) {
    const t = state.team[seat]; const before = done(state.melds[t]); const start = !opened(state, t); state.melds[t] = plan.melds; state.hands[seat] = drop(state.hands[seat], cards); state.known[seat] = drop(state.known[seat], cards); state.pick = []; state.busy = true;
    if (start) ctx.emit({ type: 'say', seat, sound: 'meld', text: { de: `Wir legen aus: ${plan.points}`, en: `Down with ${plan.points}` } });
    for (const r of done(plan.melds)) if (!before.includes(r)) { const name = isRun(r) ? runName(state) : { de: 'Canasta', en: 'Canasta' }; ctx.emit({ type: 'bonus', seat, sound: 'big', text: { de: `${name.de}! +${bonus(state, r, plan.melds[r])}`, en: `${name.en}! +${bonus(state, r, plan.melds[r])}` } }); }
  }
  const runName = (state) => (R(state).art === 'bolivia' ? { de: 'Escalera', en: 'Escalera' } : { de: 'Samba', en: 'Samba' });
  const wildBonus = (state, cards) => (R(state).zweien && !cards.some(isJoker) ? R(state).zweien : R(state).joker);
  const bonus = (state, r, cards) => (r === 'W' ? wildBonus(state, cards) : isRun(r) ? R(state).folgen : wilds(cards) ? 300 : 500);
  /** Zu dritt, einer gegen zwei: Wer zuerst das Paket nimmt, spielt allein. Die anderen legen ihre Auslagen zusammen. */
  function alone(state, seat, ctx) {
    const [a, b] = [0, 1, 2].filter((i) => i !== seat).map((i) => state.team[i]); const me = state.team[seat]; const rules = R(state); const melds = { ...state.melds[a] };
    for (const k of Object.keys(state.melds[b])) {
      const cards = state.melds[b][k]; const base = isRun(k) ? k.slice(0, 2) : k[0]; const to = isRun(k) ? null : rules.mehr && k !== 'W' && k !== '3' ? Object.keys(melds).find((x) => x[0] === base && melds[x].length < 7 && cards.length < 7 && melds[x].length + cards.length <= 7) : melds[base] ? base : null;
      if (to) { const all = [...melds[to], ...cards]; melds[to] = [...all.filter(isWild), ...all.filter((c) => !isWild(c))]; } else melds[fresh(melds, base)] = cards;
    }
    state.melds = [state.melds[me], melds]; state.reds = [state.reds[me], [...state.reds[a], ...state.reds[b]]]; state.sum = [state.sum[me], Math.max(state.sum[a], state.sum[b])]; state.team = [0, 1, 2].map((i) => (i === seat ? 0 : 1)); state.allein = seat;
    ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: 'Ich spiele allein!', en: 'I play alone!' } });
  }

  /** Was die Karten auf der Hand am Ende kosten. Schwarze Dreien können mehr kosten, als sie zählen. */
  const cost = (state, cards) => { const { schwarz } = R(state); return schwarz ? worth(cards.filter((c) => !isBlack(c))) + schwarz * cards.filter(isBlack).length : worth(cards); };
  const redWorth = (rules, n) => (rules.satz && n >= rules.satz[0] ? rules.satz[1] + (n - rules.satz[0]) * 200 : n * (n >= rules.ab ? 200 : 100));
  /** Abrechnung eines Teams: Liste aus { label, value } und die Summe. */
  function account(state, t) {
    const rules = R(state); const out = []; const own = state.melds[t]; const add = (de, en, v) => { if (v) out.push({ de, en, v }); }; const list = done(own); const sets = list.filter((r) => r !== 'W' && !isRun(r)); const clean = sets.filter((r) => !wilds(own[r])).length; const mixed = sets.length - clean; const runs = list.filter(isRun).length;
    add('ausgelegte Karten', 'cards laid out', worth(Object.values(own).flat()));
    add(clean === 1 ? 'ein echtes Canasta' : `${clean} echte Canastas`, clean === 1 ? 'one natural canasta' : `${clean} natural canastas`, clean * 500);
    add(mixed === 1 ? 'ein gemischtes Canasta' : `${mixed} gemischte Canastas`, mixed === 1 ? 'one mixed canasta' : `${mixed} mixed canastas`, mixed * 300);
    if (runs) { const { de, en } = runName(state); add(runs === 1 ? `${de === 'Samba' ? 'ein' : 'eine'} ${de}` : `${runs} ${de}s`, runs === 1 ? `one ${en.toLowerCase()}` : `${runs} ${en.toLowerCase()}s`, runs * rules.folgen); }
    if (list.includes('W')) add('Joker-Canasta', 'wild canasta', wildBonus(state, own.W)); else if (own.W && rules.offen) add('angefangene Joker-Reihe', 'unfinished meld of wild cards', -rules.offen);
    const n = state.reds[t].length; const good = rules.dreien ? list.length >= Number(rules.dreien) : Object.keys(own).length > 0; add(n === 1 ? 'eine rote Drei' : n === 4 && rules.ab === 4 && rules.art === 'klassisch' ? 'alle vier roten Dreien' : `${n} rote Dreien`, n === 1 ? 'one red three' : n === 4 && rules.ab === 4 && rules.art === 'klassisch' ? 'all four red threes' : `${n} red threes`, redWorth(rules, n) * (good ? 1 : -1));
    if (state.winner !== null && state.team[state.winner] === t) add(state.hidden ? 'verdeckt Schluss gemacht' : 'Schluss gemacht', state.hidden ? 'going out in one go' : 'going out', state.hidden ? rules.verdeckt : rules.aus);
    add('Karten auf der Hand', 'cards left in hand', -kit.sum(mates(state, t), (i) => cost(state, state.hands[i])));
    if (state.foot) add('Karten im Fuß', 'cards left in the foot', -kit.sum(mates(state, t), (i) => cost(state, state.foot[i] || [])));
    return { lines: out, sum: kit.sum(out, (x) => x.v) };
  }

  /* ------------------------------------------------------------- Ansicht */
  const names = (state, t) => mates(state, t).map(s);
  const team = (state, seat) => seat >= 0 && partners(state, seat).length > 0;      // spielt dieser Sitz mit jemandem zusammen?
  function prompt(state, seat) {
    const { phase, turn } = state; if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'frage') return seat === who(state) ? { de: `${s(turn)} fragt: Darf ich Schluss machen?`, en: `${s(turn)} asks: may I go out?` } : seat === turn ? { de: `${s(who(state))} überlegt, ob du Schluss machen darfst`, en: `${s(who(state))} is deciding whether you may go out` } : { de: `${s(turn)} möchte Schluss machen und fragt ${s(who(state))}`, en: `${s(turn)} wants to go out and asks ${s(who(state))}` };
    if (turn !== seat) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (phase === 'ziehen') { const x = pickup(state, seat); const n = R(state).draw; const all = state.pile.length; const k = grab(state); if (!state.stock.length) return { de: 'Der Stapel ist leer: Paket nehmen oder Schluss', en: 'The stock is empty: take the pile or stop' }; return x ? { de: all === 1 ? 'Zieh, oder nimm die offene Karte' : k < all ? `Zieh, oder nimm die obersten ${k} Karten vom Paket` : `Zieh, oder nimm das Paket mit ${all} Karten`, en: k < all ? `Draw, or take the top ${k} cards of the pile` : `Draw, or take the pile of ${all}` } : n > 1 ? { de: 'Zieh zwei Karten vom Stapel', en: 'Draw two cards from the stock' } : { de: 'Zieh eine Karte vom Stapel', en: 'Draw a card from the stock' }; }
    if (!state.pick.length) return { de: 'Leg aus oder wirf eine Karte ab', en: 'Lay cards down or discard one' };
    const own = state.melds[state.team[seat]]; const x = lay(state, seat, state.pick); if (x.ok) return { de: `Auslegen bringt ${x.points} Punkte`, en: `Laying these down is worth ${x.points} points` };
    if (state.pick.length === 1 && isWild(state.pick[0]) && Object.keys(own).some((r) => lay(state, seat, state.pick, { to: r }).ok)) return { de: 'Tipp eine Reihe an, oder wirf ab und friere das Paket ein', en: 'Tap a meld, or discard to freeze the pile' };
    return state.pick.length === 1 && !own[rankOf(state.pick[0])] ? { de: 'Diese Karte abwerfen?', en: 'Discard this card?' } : x.why;
  }
  function tip(state, seat) {
    const { phase, turn } = state; if (phase === 'frage' && seat === who(state)) { const v = cost(state, state.hands[seat]); return hasFoot(state, seat) ? { de: 'Sagst du Ja, ist die Runde vorbei. Deine Karten und dein ganzer Fuß zählen dann minus.', en: 'If you say yes, the round is over. Your cards and your whole foot then count against you.' } : { de: `Sagst du Ja, ist die Runde vorbei. Deine Karten zählen dann ${v} Punkte minus.`, en: `If you say yes, the round is over. Your cards then cost you ${v} points.` }; }
    if (turn !== seat || phase !== 'ziehen' && phase !== 'spielen') return null; const rules = R(state); const t = state.team[seat]; const min = need(state, t); const duo = team(state, seat); const two = rules.draw > 1;
    if (phase === 'ziehen') {
      const card = top(state); if (pickup(state, seat)) return grab(state) > 3 ? { de: 'Das ganze Paket zu nehmen ist fast immer gut: Mehr Karten heißt mehr Canastas.', en: 'Taking the whole pile is almost always good: more cards mean more canastas.' } : { de: `Mit der offenen Karte legst du gleich aus. Vom Stapel bekommst du dafür ${two ? 'zwei neue Karten' : 'eine neue Karte'}.`, en: `The open card lets you lay down right away. The stock gives you ${two ? 'two new cards' : 'one new card'} instead.` };
      if (card && isBlack(card)) return { de: 'Eine schwarze Drei sperrt das Paket für dich.', en: 'A black three blocks the pile for you.' };
      if (card && isWild(card)) return { de: 'Auf Joker und Zweien darf niemand das Paket nehmen.', en: 'Nobody may take the pile when a wild card is on top.' };
      return frozen(state, seat) ? { de: min ? `Vor ${duo ? 'eurer' : 'deiner'} ersten Auslage brauchst du für das Paket zwei passende Karten auf der Hand.` : 'Das Paket ist gefroren: Du brauchst zwei passende Karten auf der Hand.', en: min ? 'Before your first meld you need two matching cards in hand to take the pile.' : 'The pile is frozen: you need two matching cards in hand.' } : { de: 'Für das Paket muss die oberste Karte zu euren Reihen oder zu deiner Hand passen.', en: 'To take the pile, its top card must fit your melds or your hand.' };
    }
    if (min && big(state, t)) return { de: 'Ihr habt schon 7000 Punkte. Deshalb muss die erste Auslage ein ganzes Canasta enthalten.', en: 'You already have 7000 points, so your first meld must include a whole canasta.' };
    if (min && rules.folgen) return { de: `Drei gleiche Karten oder drei einer Farbe in Folge sind eine Reihe. ${duo ? 'Eure' : 'Deine'} erste Auslage braucht zusammen ${min} Punkte.`, en: `Three of a kind or three in a row of one suit make a meld. Your first one needs ${min} points in total.` };
    if (min) return { de: `Drei gleiche Karten sind eine Reihe. ${duo ? 'Eure' : 'Deine'} erste Auslage braucht zusammen ${min} Punkte.`, en: `Three of a kind make a meld. Your first one needs ${min} points in total.` };
    if (hasFoot(state, seat)) return { de: 'Werd deine Karten los. Ist die Hand leer, nimmst du deinen Fuß auf, das zweite Blatt.', en: 'Get rid of your cards. Once your hand is empty you pick up your foot, the second hand.' };
    if (canAsk(state, seat)) return { de: 'Du könntest Schluss machen. Dein Partner entscheidet mit, denn seine Karten zählen dann minus.', en: 'You could go out. Your partner has a say, because their cards will then count against you.' };
    if (rules.fuss && !meets(rules, state.melds[t])) { const [de, en] = lacks(rules, state.melds[t]); return { de: `Zum Schlussmachen ${/^\d/.test(de) ? 'fehlen' : 'fehlt'} noch ${de}. Echt heißt: ohne Joker und Zweien.`, en: `To go out you still need ${en}. Natural means without jokers and twos.` }; }
    if (!done(state.melds[t]).length) return rules.folgen ? { de: `Sieben gleiche sind ein Canasta. Sieben in Folge und in einer Farbe bringen sogar ${rules.folgen} Punkte.`, en: `Seven of a kind are a canasta. Seven in a row of one suit even earn ${rules.folgen} points.` } : { de: `Sieben gleiche sind ein Canasta. Joker und Zweien helfen, höchstens ${rules.wild === 2 ? 'zwei' : 'drei'} je Reihe.`, en: `Seven of a kind are a canasta. Wild cards help, at most ${rules.wild === 2 ? 'two' : 'three'} in each.` };
    return { de: 'Wirf ab, was die anderen nicht brauchen können. Eine schwarze Drei ist immer sicher.', en: 'Discard what the others cannot use. A black three is always safe.' };
  }

  return {
    /* Für ai.js */
    lay, pickup, ready, whole, frozen, need, big, done, meets, value, cost, isWild, isRed, isBlack, isJoker, isRun, groupOf, runsIn, grab, redWorth, account, rules: R,

    /** Hand and Foot geht üblicherweise über vier Runden, alles andere bis zu einem Punktziel. */
    rounds: ({ options }) => (options.art === 'handfuss' && !options.zielfuss ? 4 : null),

    setup(ctx) {
      const n = ctx.players; const { r: rules, packs, each, turm } = regeln(ctx.options, n, ctx); const team = ctx.teams || Array.from({ length: n }, (_, i) => i); const teams = Math.max(...team) + 1;
      const stock = kit.shuffle(kit.buildDeck({ ...ctx.manifest.deck, copies: packs }), ctx.rng); const reds = Array.from({ length: teams }, () => []);
      const hands = Array.from({ length: n }, (_, i) => { const h = []; while (h.length < each) { const c = stock.pop(); if (isRed(c)) reds[team[i]].push(c); else h.push(c); } return sorted(h); });
      const foot = rules.fuss ? hands.map(() => stock.splice(-each)) : null;
      const pile = [stock.pop()]; while (isWild(pile.at(-1)) || isRed(pile.at(-1))) pile.push(stock.pop());
      if (turm) pile.unshift(...stock.splice(-Math.max(1, (at(pile.at(-1)) < 0 ? 3 : at(pile.at(-1)) + 4) - pile.length)));   // italienisch: so viele Karten, wie die offene zählt, Bube 11 bis Ass 14
      ctx.emit({ type: 'deal' });
      return {
        phase: 'ziehen', turn: (ctx.dealer + 1) % n, hands, stock, pile, team, reds, melds: Array.from({ length: teams }, () => ({})), sum: Array.from({ length: teams }, (_, t) => ctx.totals?.[team.indexOf(t)] || 0), rules,
        pick: [], neu: [], known: hands.map(() => []), laid: hands.map(() => false), busy: false, winner: null, hidden: false, dry: false, turns: 0, steps: 0,
        antwort: null, frage: [], ...(foot ? { foot } : {}), ...(rules.folgen ? { nach: hands.map(() => false) } : {}), ...(rules.solo ? { allein: null, je: hands.map((_, i) => ctx.totals?.[i] || 0) } : {}),
      };
    },

    turn: who,

    legal(state, seat) {
      if (state.phase === 'ende' || seat !== who(state)) return [];
      if (state.phase === 'frage') return [{ id: 'ja', label: { de: 'Ja, mach Schluss', en: 'Yes, go out' }, tone: 'gold', pace: 1.4 }, { id: 'nein', label: { de: 'Nein, noch nicht', en: 'No, not yet' }, tone: 'muted', pace: 1.4 }];
      const rules = R(state); const t = state.team[seat]; const { pick } = state; const hand = state.hands[seat]; const own = state.melds[t]; const foot = hasFoot(state, seat);
      const list = hand.map((card) => ({ id: `wahl:${card}`, card, selected: pick.includes(card) }));
      const sort = rules.folgen ? { id: 'sortieren', label: state.nach?.[seat] ? { de: 'Nach Wert sortieren', en: 'Sort by rank' } : { de: 'Nach Farbe sortieren', en: 'Sort by suit' }, tone: 'muted', quiet: true } : null;
      if (state.phase === 'ziehen') {
        if (state.stock.length) list.push({ id: 'stapel', card: '?stock0', label: rules.draw > 1 ? { de: 'Zwei Karten ziehen', en: 'Draw two cards' } : { de: 'Karte ziehen', en: 'Draw a card' }, tone: 'gold' }); else list.push({ id: 'schluss', label: { de: 'Runde beenden', en: 'End the round' }, tone: 'muted' });
        if (pickup(state, seat)) list.push({ id: 'paket', card: top(state), label: { de: `Paket nehmen (${grab(state)})`, en: `Take the pile (${grab(state)})` }, tone: 'blue' });
        if (sort) list.push(sort); return list;
      }
      const x = pick.length ? lay(state, seat, pick) : null; const grows = x?.ok && (rules.mehr ? Object.keys(x.melds).every((k) => own[k]) : pick.every((c) => own[rankOf(c)]));
      if (x?.ok) list.push({ id: 'auslegen', label: x.rest === 0 ? (foot ? { de: 'Auslegen und Fuß nehmen', en: 'Lay down, take the foot' } : { de: 'Auslegen und Schluss', en: 'Lay down and go out' }) : grows ? { de: 'Anlegen', en: 'Add to melds' } : { de: 'Auslegen', en: 'Lay down' }, tone: 'gold' });
      if (pick.length && (rules.folgen || pick.every(isWild))) for (const r of Object.keys(own)) if (lay(state, seat, pick, { to: r }).ok) list.push({ id: `an:${r}`, zone: `m${t}${r}`, title: isRun(r) ? { de: `Zur ${SUIT[r[1]][0]}`, en: `Add to the ${SUIT[r[1]][1]}` } : { de: `Zu den ${dative(NAME[r[0]][0])}`, en: `Add to the ${NAME[r[0]][1]}` } });
      if (pick.length === 1 && mayDrop(state, seat)) list.push({ id: 'abwerfen', label: hand.length === 1 ? (foot ? { de: 'Abwerfen und Fuß nehmen', en: 'Discard, take the foot' } : { de: 'Abwerfen und Schluss', en: 'Discard and go out' }) : { de: 'Abwerfen', en: 'Discard' }, tone: 'red', zone: 'pile' });
      if (canAsk(state, seat)) list.push({ id: 'fragen', label: { de: 'Darf ich Schluss machen?', en: 'May I go out?' }, tone: 'blue' });
      if (!x?.ok) { const fit = ready(state, seat); if (fit && !(pick.length === fit.length && pick.every((c) => fit.includes(c)))) list.push({ id: 'fertige', label: need(state, t) ? { de: 'Erste Auslage wählen', en: 'Pick first meld' } : { de: 'Passende wählen', en: 'Pick what fits' }, tone: 'green', quiet: true, assist: true }); }
      if (pick.length > 1 && !x?.ok) list.push({ id: 'leeren', label: { de: 'Auswahl weg', en: 'Clear' }, tone: 'muted', quiet: true });
      if (sort) list.push(sort); return list;
    },

    /** Ohne Spielhilfe stehen „Auslegen“ und das Paket immer bereit, auch wenn es nicht geht. */
    tempting(state, seat) {
      if (state.phase === 'ende' || state.phase === 'frage' || seat !== state.turn) return [];
      if (state.phase === 'ziehen') return pickup(state, seat) || !state.pile.length ? [] : [{ id: 'paket', label: { de: `Paket nehmen (${grab(state)})`, en: `Take the pile (${grab(state)})` }, tone: 'blue', why: isBlack(top(state)) || isWild(top(state)) ? { de: 'Diese Karte sperrt das Paket', en: 'That card blocks the pile' } : frozen(state, seat) ? { de: 'Gefroren: Dafür brauchst du zwei passende Karten und genug Punkte', en: 'Frozen: you need two matching cards and enough points' } : { de: 'Die oberste Karte passt nirgends', en: 'The top card does not fit anywhere' } }];
      const x = state.pick.length > 1 ? lay(state, seat, state.pick) : null; return x && !x.ok ? [{ id: 'auslegen', label: { de: 'Auslegen', en: 'Lay down' }, tone: 'gold', why: x.why }] : [];
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':'); state.steps += 1; if (state.steps > BRAKE && state.steps > state.turns * 12) { state.dry = true; finish(state, null, ctx); return; }
      if (verb === 'wahl') { tap(state, seat, arg, ctx.guided); return; }
      if (verb === 'leeren') { state.pick = []; return; }
      if (verb === 'sortieren') { state.nach[seat] = !state.nach[seat]; return; }
      if (verb === 'fertige') { state.pick = ready(state, seat).slice(); return; }
      if (verb === 'schluss') { state.dry = true; finish(state, null, ctx); return; }
      if (verb === 'fragen') { const n = state.hands.length; state.frage = partners(state, seat).sort((a, b) => (a - seat + n) % n - (b - seat + n) % n); state.phase = 'frage'; state.pick = []; ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: 'Darf ich Schluss machen?', en: 'May I go out?' } }); return; }
      if (verb === 'ja' || verb === 'nein') {
        ctx.emit({ type: 'say', seat, sound: verb === 'ja' ? 'bid' : 'pass', text: verb === 'ja' ? { de: 'Ja, mach!', en: 'Yes, go ahead!' } : { de: 'Nein, warte noch!', en: 'No, wait!' } }); state.frage = verb === 'ja' ? state.frage.slice(1) : []; if (state.frage.length) return;
        state.antwort = verb; state.phase = 'spielen'; if (verb === 'nein') return;
        const me = state.turn; const all = whole(state, me); spread(state, me, lay(state, me, all), all, ctx);   // wer Ja hört, macht auch Schluss
        if (state.hands[me].length) { state.pile.push(...state.hands[me]); state.hands[me] = []; state.known[me] = []; } finish(state, me, ctx); return;
      }
      if (verb === 'stapel') { const n = R(state).draw; const left = draw(state, seat, n, ctx); state.hands[seat] = sorted(state.hands[seat]); if (left === n) { state.dry = true; finish(state, null, ctx); return; } state.phase = 'spielen'; return; }
      if (verb === 'paket') {
        const { cards: used, plan } = pickup(state, seat); const from = state.pile.length - grab(state); const rest = state.pile.slice(from, -1); state.pile = state.pile.slice(0, from); const red = rest.filter(isRed); if (red.length) state.reds[state.team[seat]].push(...red);
        const mine = drop(rest, red); ctx.emit({ type: 'say', seat, sound: 'take', text: mine.length > 5 ? { de: 'Das ganze Paket!', en: 'The whole pile!' } : { de: 'Das Paket nehme ich', en: 'I take the pile' } });
        spread(state, seat, plan, used, ctx); state.hands[seat] = sorted([...state.hands[seat], ...mine]); state.known[seat].push(...mine); state.neu = mine; state.phase = 'spielen'; if (R(state).solo && state.allein === null) alone(state, seat, ctx);
        emptied(state, seat, ctx); return;
      }
      if (verb === 'auslegen' || verb === 'an') { const used = state.pick; spread(state, seat, lay(state, seat, used, verb === 'an' ? { to: arg } : {}), used, ctx); emptied(state, seat, ctx); return; }
      const card = state.pick[0]; state.hands[seat] = drop(state.hands[seat], [card]); state.known[seat] = drop(state.known[seat], [card]); const ice = frozen(state, -1); state.pile.push(card);
      if (!state.hands[seat].length && !hasFoot(state, seat)) { finish(state, seat, ctx); return; }
      if (isWild(card) && !ice) ctx.emit({ type: 'say', seat, sound: 'close', text: { de: 'Eingefroren!', en: 'Frozen!' } }); else if (isBlack(card)) ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Gesperrt!', en: 'Blocked!' } });
      else if (state.hands[seat].length === 1 && !hasFoot(state, seat)) ctx.emit({ type: 'say', seat, sound: 'last', text: { de: 'Letzte Karte!', en: 'Last card!' } });
      emptied(state, seat, ctx); follow(state, ctx);
    },

    /** goal: was die KI insgesamt vorhat, { cards, act } aus goal() in ai.js. So sagt der Tipp zu jeder Karte, wofür sie gut ist. */
    explain(state, seat, id, goal) {
      const [verb, arg] = id.split(':'); const card = state.pick[0]; const rules = R(state); const duo = team(state, seat);
      if (verb === 'leeren') return { de: 'diese Karten passen nicht zusammen', en: 'these cards do not go together' };
      if (verb === 'fragen') return { de: 'du könntest Schluss machen, dein Partner entscheidet mit', en: 'you could go out, and your partner has a say' };
      if (verb === 'ja') return { de: 'jetzt aufzuhören bringt euch mehr als weiterzuspielen', en: 'stopping now is worth more than playing on' };
      if (verb === 'nein') return { de: 'ihr könnt noch mehr auslegen', en: 'you can still lay down more' };
      if (verb === 'wahl') {
        if (state.pick.includes(arg)) return { de: 'wieder abwählen, die brauchst du gerade nicht', en: 'deselect it, you do not need it right now' };
        const act = goal?.act || ''; const rest = (goal?.cards || []).filter((c) => c !== arg);
        if (act === 'abwerfen') return isWild(arg) ? { de: 'abwerfen, das friert das Paket ein', en: 'discard it, that freezes the pile' } : isBlack(arg) ? { de: 'abwerfen, das sperrt das Paket für den Nächsten', en: 'discard it, that blocks the pile for the next player' } : { de: 'abwerfen, damit kann der Nächste wohl wenig anfangen', en: 'discard it, the next player can probably do little with it' };
        if (act.startsWith('an:')) { const k = act.slice(3); const r = isRun(k) ? SUIT[k[1]] : NAME[k[0]]; return { de: `an die ${r[0]} anlegen`, en: `add it to the ${r[1]}` }; }
        if (act === 'auslegen') return !isWild(arg) && groupOf(rules, state.melds[state.team[seat]], rankOf(arg)) ? { de: `passt an ${duo ? 'eure' : 'deine'} Reihe`, en: 'it fits your meld' } : rest.length ? { de: `zusammen mit ${rest.length === 1 ? 'einer weiteren Karte' : `${rest.length} weiteren Karten`} auslegen`, en: `lay it down with ${rest.length} more ${rest.length === 1 ? 'card' : 'cards'}` } : { de: 'auslegen', en: 'lay it down' };
        return { de: 'damit geht es weiter', en: 'that is the next step' };
      }
      if (verb === 'paket') return grab(state) > 4 ? { de: `das sind ${grab(state)} Karten auf einmal`, en: `that is ${grab(state)} cards at once` } : { de: 'damit legst du gleich etwas aus', en: 'you lay something down right away' };
      if (verb === 'stapel') return { de: 'das Paket lohnt sich gerade nicht oder ist gesperrt', en: 'the pile is blocked or not worth it' };
      if (verb === 'auslegen' || verb === 'fertige' || verb === 'an') return hasFoot(state, seat) ? { de: 'so kommst du schneller an deinen Fuß', en: 'that gets you to your foot sooner' } : { de: `was liegt, zählt für ${duo ? 'euch' : 'dich'}`, en: 'cards on the table count for you' };
      if (verb === 'abwerfen') return isBlack(card) ? { de: 'die sperrt das Paket für den Nächsten', en: 'it blocks the pile for the next player' } : isWild(card) ? { de: 'das friert das Paket ein', en: 'that freezes the pile' } : { de: 'damit kann der Nächste wohl wenig anfangen', en: 'the next player can probably do little with it' };
      return null;
    },

    view(state, seat) {
      const { phase } = state; const rules = R(state); const over = phase === 'ende'; const mineTeam = seat >= 0 ? state.team[seat] : 0; const duo = seat >= 0 ? team(state, seat) : partners(state, 0).length > 0; const teams = state.melds.length;
      const own = seat >= 0 ? state.hands[seat] : []; const line = {}; if (rules.folgen) runsIn(own).forEach((x, i) => { for (const c of x.cards) line[c] = i % 4 + 1; });   // Folgen auf der Hand bekommen einen Strich
      const lined = (state.nach?.[seat] ? bySuit : sorted)(own).map((c) => show(c, { ...(state.neu.length < 4 && state.neu.includes(c) && state.turn === seat ? { mark: { de: 'neu', en: 'new' } } : {}), ...(line[c] ? { set: line[c] } : {}) }));
      const zones = state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? lined : over ? sorted(h).map((c) => show(c)) : hide(h.length, `h${i}-`) })); if (rules.mehr && seat >= 0) Object.assign(zones[seat], { sweep: true, step: 0.28 });
      const ice = state.pile.filter((c) => isWild(c) || isRed(c)).at(-1); const card = top(state);
      zones.push({ id: 'stock', kind: 'stack', keep: true, count: state.stock.length, cards: hide(Math.min(1, state.stock.length), 'stock'), label: { de: 'Stapel', en: 'Stock' } });
      zones.push({ id: 'pile', kind: 'stack', keep: true, count: state.pile.length, cards: [...(ice && ice !== card ? [show(ice, { turned: true })] : []), ...(card ? [show(card)] : [])], label: state.pile.length && (rules.gefroren || ice) ? { de: 'gefroren', en: 'frozen' } : { de: 'Paket', en: 'Pile' } });
      if (seat >= 0 && !over && hasFoot(state, seat)) zones.push({ id: 'fuss', kind: 'stack', keep: true, count: state.foot[seat].length, cards: hide(1, 'fuss'), label: { de: 'Dein Fuß', en: 'Your foot' } });
      state.melds.forEach((list, t) => {
        const mine = t === mineTeam && seat >= 0; const they = names(state, t); const band = { id: `t${t}`, mine, label: mine ? (duo ? { de: 'Wir', en: 'Us' } : { de: 'Du', en: 'You' }) : they.length > 2 ? { de: 'Gegner', en: 'Them' } : { de: they.join(' und '), en: they.join(' and ') } };
        if (state.reds[t].length) zones.push({ id: `r${t}`, kind: 'row', band, cards: state.reds[t].map((c) => show(c)) });
        const keys = Object.keys(list).sort((a, b) => isRun(b) - isRun(a) || (isRun(a) ? 'CSHD'.indexOf(a[1]) - 'CSHD'.indexOf(b[1]) : `${RANKS}3W`.indexOf(a[0]) - `${RANKS}3W`.indexOf(b[0])) || (a < b ? -1 : 1));
        for (const r of keys) {
          const cs = list[r]; const full = cs.length >= 7; const clean = pure(cs) || r === 'W';
          // Ein fertiges Canasta liegt als Päckchen: oben Rot heißt echt, oben Schwarz heißt gemischt
          const lid = full && (isRun(r) ? cs.at(-1) : cs.find((c) => !isWild(c) && 'HD'.includes(c[0]) === clean) || cs.find((c) => !isWild(c)) || cs[0]);
          const tag = isRun(r) ? { mark: { de: 'Folge', en: 'run' }, tone: 'blue' } : full ? { mark: clean ? { de: 'echt', en: 'pure' } : undefined } : null; zones.push({ id: `m${t}${r}`, kind: full ? 'stack' : 'row', band, count: cs.length, cards: full ? [show(lid, tag)] : cs.map((c, i) => show(c, i ? null : tag)) });
        }
      });
      const seats = state.hands.map((h, i) => {
        const badges = []; if (state.allein === i) badges.push({ text: { de: 'allein', en: 'alone' }, tone: 'red' }); if (duo && seat >= 0 && i !== seat && state.team[i] === mineTeam) badges.push({ text: { de: 'Partner', en: 'partner' }, tone: 'gold' }); if (rules.fuss && !over && i !== seat && !hasFoot(state, i)) badges.push({ text: { de: 'Fuß', en: 'foot' }, tone: 'green' });
        if (over) badges.push(i === state.winner ? { text: { de: 'Schluss', en: 'out' }, tone: 'green' } : { text: `−${cost(state, [...h, ...(state.foot?.[i] || [])])}`, tone: 'red' }); else if (h.length === 1 && i !== seat && !hasFoot(state, i)) badges.push({ text: { de: 'letzte Karte', en: 'last card' }, tone: 'red' });
        return { cards: h.length, badges };
      });
      const facts = []; const min = seat >= 0 && !over ? need(state, mineTeam) : 0; const minus = (v) => String(v + 0).replace('-', '−');
      if (min) { const x = state.pick.length && state.turn === seat ? worth(state.pick) : 0; const need7 = big(state, mineTeam); facts.push({ label: { de: 'Erste Auslage', en: 'First meld' }, value: need7 ? { de: 'mit Canasta', en: 'with a canasta' } : x ? { de: `${x} von ${min}`, en: `${x} of ${min}` } : { de: `ab ${min} Punkten`, en: `${min} points` } }); }
      if (seat >= 0 && !over && state.je) { if (state.je.some((x) => x)) state.je.forEach((v, i) => facts.push({ label: i === seat ? { de: 'Du', en: 'You' } : s(i), value: minus(v) })); }
      else if (seat >= 0 && !over && state.sum.some((x) => x)) state.sum.forEach((v, t) => facts.push({ label: t === mineTeam ? (duo ? { de: 'Wir', en: 'Us' } : { de: 'Du', en: 'You' }) : duo && teams === 2 ? { de: 'Gegner', en: 'Them' } : { de: names(state, t).join(', '), en: names(state, t).join(', ') }, value: minus(v) }));
      return { phase: over ? 'ende' : 'auslegen', prompt: prompt(state, seat), ...(state.turn === seat && phase === 'spielen' ? { plain: state.pick.length ? { de: `Du hast ${state.pick.length} ${state.pick.length === 1 ? 'Karte' : 'Karten'} gewählt`, en: `You have selected ${state.pick.length} ${state.pick.length === 1 ? 'card' : 'cards'}` } : { de: 'Leg aus oder wirf eine Karte ab', en: 'Lay cards down or discard one' } } : null), tip: tip(state, seat), seats, zones, facts, counts: true, dealer: null };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const all = state.melds.map((_, t) => account(state, t)); const best = Math.max(...all.map((x) => x.sum));
      const lines = all.flatMap((x, t) => x.lines.map((l) => ({ label: { de: `${names(state, t).join(', ')}: ${l.de}`, en: `${names(state, t).join(', ')}: ${l.en}` }, value: String(l.v).replace('-', '−') })));
      const winners = state.team.map((_, i) => i).filter((i) => all[state.team[i]].sum === best); const w = state.winner;
      const plus = (v) => (v < 0 ? `−${-v}` : `+${v}`);
      const feats = state.team.map((t, i) => { const own = done(state.melds[t]).map((r) => state.melds[t][r]); return [own.filter((x) => !x.some(isWild)).length > 1 && 'rein', state.hidden && w === i && 'verdeckt', own.length > 5 && 'sechs', w === i && 'schluss', state.reds[t].length > 3 && 'dreien'].filter(Boolean); });   // besondere Erfolge (paket.json, feats)
      return {
        points: state.team.map((t) => all[t].sum), winners, lines, ...(feats.some((f) => f.length) ? { feats } : {}),
        title: w === null ? { de: 'Der Stapel ist leer', en: 'The stock ran out' } : state.hidden ? { de: `Verdeckt Schluss: ${s(w)}`, en: `Out in one go: ${s(w)}` } : { de: `Schluss: ${s(w)}`, en: `Went out: ${s(w)}` },
        heads: state.team.map((t) => { const v = plus(all[t].sum); const n = mates(state, t).length; return n > 1 ? { de: `${v} für euch`, en: n > 2 ? `${v} for your team` : `${v} for you two` } : { de: `${v} Punkte`, en: `${v} points` }; }),
      };
    },

    /** Mischt fremde Hände, alle Füße und den Stapel neu. Was im Paket lag und noch auf einer Hand ist, wissen alle. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const others = state.hands.map((_, i) => i).filter((i) => i !== seat); const pool = [...state.stock, ...others.flatMap((i) => drop(state.hands[i], state.known[i])), ...(state.foot || []).flatMap((f) => f || [])];
      const cs = kit.shuffle(pool.filter((c) => !isRed(c)), rng);
      for (const i of others) x.hands[i] = sorted([...state.known[i], ...cs.splice(0, state.hands[i].length - state.known[i].length)]);
      x.stock = kit.shuffle([...cs, ...pool.filter(isRed)], rng); if (state.foot) x.foot = state.foot.map((f) => (f ? x.stock.splice(0, f.length) : null)); if (seat !== state.turn) { x.pick = []; x.neu = []; } return x;
    },
  };

  /** Abwerfen darf man die letzte Karte nur, wenn das Team genug Canastas hat (und der Partner einverstanden ist). */
  function mayDrop(state, seat) { return state.hands[seat].length > 1 || mayEnd(state, seat, state.melds[state.team[seat]]); }
};
