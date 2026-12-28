/*
 * KI für Gin Rommé. Stufe 1 hält nur den Rest klein und verschätzt sich dabei. Stufe 2 achtet
 * zusätzlich darauf, was der Gegner von der Ablage genommen und liegen gelassen hat. Stufe 3 rechnet
 * jede denkbare nächste Karte durch (in Messungen war das mehr wert als Vorsicht beim Abwerfen).
 * Vor dem Klopfen denkt sie sich viele mögliche Gegnerblätter aus und schätzt, ob Weiterspielen
 * mehr bringt. Die Zugabe von 4 Punkten gleicht aus, dass sie beim Durchspielen einfacher spielt.
 *
 * Hausregeln: Welche Reihen es gibt und was ein Ass kostet, sagt das Rechenwerk des Spiels (game.calc). Zuschläge je Runde und
 * die Partien bei Hollywood machen einen Sieg mehr wert als den anderen, das fließt ins Klopfen ein. Darf man nur mit Gin
 * aufhören, sammelt sie genauso weiter: In Messungen war kein Plan besser, der nur auf passende Karten und nicht auf die Punkte sah.
 *
 * Karten sind Zahlen: Farbe × 13 + Höhe (Ass 0 … König 12). Eine Hand ist je Farbe ein Bitmuster.
 */
export default (kit) => {
  const SUITS = 'CHSD'; const RANKS = 'A23456789TJQK';
  const num = (id) => SUITS.indexOf(id[0]) * 13 + RANKS.indexOf(id[1]); const id = (c) => `${SUITS[(c / 13) | 0]}${RANKS[c % 13]}.0`;
  /** Abstand zweier Höhen. Passt das Ass auch über den König, liegen die beiden nebeneinander. */
  const apart = (w, a, b) => { const d = Math.abs((a % 13) - (b % 13)); return w.round ? Math.min(d, 13 - d) : d; };

  /** Übrige Punkte der Hand (Liste von Zahlen), ohne skip und mit extra. game ist hier das Rechenwerk für die geltenden Regeln. */
  const M = [0, 0, 0, 0];
  function rest(game, hand, skip = -1, extra = -1) {
    M[0] = M[1] = M[2] = M[3] = 0; for (const c of hand) if (c !== skip) M[(c / 13) | 0] |= 1 << (c % 13);
    if (extra >= 0) M[(extra / 13) | 0] |= 1 << (extra % 13);
    return game.left(M[0], M[1], M[2], M[3]);
  }
  /** Kleinster Rest, wenn man mit extra elf Karten hat und die beste ablegt (nicht extra selbst, falls keep). */
  function after(game, hand, extra, keep = false) {
    let best = keep ? 999 : rest(game, hand); for (const c of hand) { const n = rest(game, hand, c, extra); if (n < best) best = n; } return best;
  }

  /** Was weiß der Sitz? */
  function look(state, seat, game, part) {
    const o = game.opt(state); const calc = game.calc(state); const val = Array.from({ length: 52 }, (_, c) => calc.worth(id(c)));
    const rules = { calc, val, round: o.ass !== 'unten', wrap: o.ass === 'rund', gin: o.gin, under: o.unter, box: part.box, mine: part.mine, his: part.his };
    const you = 1 - seat; const hand = state.hands[seat].map(num); const pile = state.pile.map(num); const theirs = state.known[you].map(num);
    const seen = new Set([...hand, ...pile, ...theirs]); const unseen = []; for (let c = 0; c < 52; c++) if (!seen.has(c)) unseen.push(c);
    return { ...rules, hand, pile, theirs, unseen, refused: state.refused[you].map(num), size: state.hands[you].length, limit: state.limit, stock: state.stock.length, draws: state.draws };
  }

  /** Wie sehr hilft die Karte dem Gegner? Zählt, welche Kombinationen er damit fertig hätte. */
  function danger(w, card) {
    const s = (card / 13) | 0; const r = card % 13; const have = new Set(w.theirs); const free = new Set(w.unseen); const p = w.size / Math.max(w.size, w.unseen.length);
    const odds = (c) => (have.has(c) ? 1 : free.has(c) ? p : 0); let sum = 0;
    const others = [0, 1, 2, 3].filter((x) => x !== s).map((x) => odds(x * 13 + r)); sum += others[0] * others[1] + others[0] * others[2] + others[1] * others[2];
    for (let from = r - 2; from <= r; from++) if ((from >= 0 && from + 2 < 13) || (w.round && [11, -2].includes(from)) || (w.wrap && [12, -1].includes(from))) { let q = 1; for (let k = from; k < from + 3; k++) if (k !== r) q *= odds(s * 13 + (k + 13) % 13); sum += q; }
    for (const x of w.refused) if (x % 13 === r || (((x / 13) | 0) === s && apart(w, x, r) === 1)) sum *= 0.7;   // Nachbarn hat er schon verschmäht
    return sum;
  }
  /** Wie gut steht eine Zehnerhand da? Kleiner ist besser: Rest jetzt und im Schnitt nach der nächsten Karte. */
  function outlook(game, w, hand, deep) {
    const now = rest(game, hand);
    if (!deep) return now; let sum = 0;
    for (const u of w.unseen) sum += Math.min(now, after(game, hand, u)); return now * 0.15 + (sum / Math.max(1, w.unseen.length)) * 1.1;
  }

  /** Denkbares Gegnerblatt. Je länger die Runde dauert, desto besser geordnet: aus mehreren Zufallsblättern das beste. */
  function guess(game, w, rng, n = w.size) {
    let best = null; let low = 1e9; const tries = 1 + Math.floor(w.draws / 2.5);
    for (let t = 0; t < tries; t++) {
      const pool = w.unseen.slice(); const hand = w.theirs.slice(); while (hand.length < n && pool.length) { const k = (rng() * pool.length) | 0; hand.push(pool[k]); pool[k] = pool.at(-1); pool.pop(); }
      const left = rest(game, hand); if (left < low) { low = left; best = hand; }
    }
    return best;
  }

  /* ---------------------------------------------------------- Durchspielen */
  /** Einfacher Zug für das Durchspielen: Rest klein halten, bei Gleichstand das Höchste weg. */
  function shed(game, w, hand, not) { let best = -1; let low = 1e9; for (const c of hand) { if (c === not) continue; const v = rest(game, hand, c) - w.val[c] * 0.04 + near(w, hand, c) * 0.9; if (v < low) { low = v; best = c; } } return best; }
  const near = (w, hand, c) => { let n = 0; for (const x of hand) if (x !== c && (x % 13 === c % 13 || (((x / 13) | 0) === ((c / 13) | 0) && apart(w, x, c) < 3))) n++; return n; };
  /** So viel ist ein Sieg mit points für den Klopfer wert, eine Niederlage ist negativ: samt Kasten und in allen Partien, in denen er zählt. */
  const stake = (w, points, me) => (points > 0 ? points + w.box : points - w.box) * (points > 0 === me ? w.mine : w.his);
  /** Ergebnis in Punkten aus Sicht des Klopfers. Beim Anlegen genügt hier eine Schätzung. */
  function settle(game, w, mine, theirs) {
    const a = rest(game, mine); const b = rest(game, theirs); if (a === 0) return w.gin + b;
    let c = b; if (b) { const melds = game.arrange(mine.map(id)).melds; c = game.layOff(theirs.map(id), melds).left; }
    return c <= a ? -(w.under + a - c) : c - a;
  }
  /** Spielt die Runde ab hier zu Ende. me hat gerade abgelegt, der Gegner ist dran. */
  function playout(game, w, mine, theirs, up, rng) {
    const pool = w.unseen.filter((c) => !theirs.includes(c)); for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    const hands = [mine.slice(), theirs.slice()]; let who = 1; let top = up; let stock = Math.min(w.stock, pool.length);
    for (let n = 0; n < 40 && stock > 2; n++) {
      const h = hands[who]; const now = rest(game, h); let card; let taken = -1;
      if (top >= 0 && after(game, h, top, true) < now - 3) { card = top; taken = top; } else { card = pool[--stock]; if (card === undefined) break; }
      h.push(card); const d = shed(game, w, h, taken); h.splice(h.indexOf(d), 1); top = d; const left = rest(game, h);
      if (left <= w.limit) { const v = stake(w, settle(game, w, h, hands[1 - who]), who === 0); return who === 0 ? v : -v; }
      who = 1 - who;
    }
    return 0;
  }

  /** Entscheidung im Duell: seat ist 0 oder 1, legal und state kennen nur diesen Tisch. */
  function decide({ seat, level, rng, legal, state, kern, part }) {
    const has = (x) => legal.some((a) => a.id === x); if (has('gross')) return 'gross';
    const w = look(state, seat, kern, part); const { hand, calc } = w;

    /* Ziehen: Lohnt die offene Karte? */
    if (has('nehmen') || has('ablage') || has('stapel')) {
      const yes = has('nehmen') ? 'nehmen' : 'ablage'; const no = has('passen') ? 'passen' : 'stapel'; if (!has(yes)) return no;
      const top = w.pile.at(-1); const now = rest(calc, hand); const then = after(calc, hand, top, true);
      if (level === 1) return then < now - 2 || (then < now && rng() < 0.5) ? yes : no;
      const joins = rest(calc, hand, -1, top) - now < 0;                          // steckt sie danach in einer Kombination?
      if (then <= w.limit && then < now && (joins || then <= 5)) return yes;
      if (joins) return yes;
      let sum = 0; for (const u of w.unseen) sum += Math.min(now, after(calc, hand, u)); const stock = sum / Math.max(1, w.unseen.length);
      return then < stock - (level > 2 ? 1.5 : 6) ? yes : no;
    }

    /* Ablegen oder klopfen */
    const plays = legal.filter((a) => a.card).map((a) => num(a.card)); const knock = has('klopfen') && kern.knockWith(state, seat);
    if (knock && knock.left === 0) return 'klopfen';
    if (level === 1) {
      if (knock && rng() < 0.85) return 'klopfen'; let best = plays[0]; let low = 1e9;
      for (const c of plays) { const v = rest(calc, hand, c) + rng() * 5; if (v < low) { low = v; best = c; } } return `ab:${id(best)}`;
    }
    let best = plays[0]; let low = 1e9; const deep = level > 2;
    for (const c of plays) {
      const ten = hand.filter((x) => x !== c); const v = outlook(calc, w, ten, deep) + (deep ? 0 : danger(w, c) * 6) - w.val[c] * 0.05; if (v < low) { low = v; best = c; }
    }
    if (!knock) return `ab:${id(best)}`;
    if (!deep) return knock.left <= 10 && (w.draws < 14 || knock.left <= 5) ? 'klopfen' : `ab:${id(best)}`;

    // Klopfen oder weiter? Beides an denselben gedachten Gegnerblättern messen
    const mine = hand.filter((c) => id(c) !== knock.card); const stay = hand.filter((c) => c !== best); let a = 0; let b = 0; let n = 0; const end = performance.now() + 150;
    for (; n < 160 && (n < 24 || performance.now() < end); n++) { const theirs = guess(calc, w, rng, 10); a += stake(w, settle(calc, w, mine, theirs), true); b += playout(calc, w, stay, theirs, best, rng); }
    return a / n >= b / n + 2 * (w.mine + w.his) ? 'klopfen' : `ab:${id(best)}`;
  }

  return {
    choose({ seat, level = 2, rng, legal, sample, game }) {
      // Zu dritt und zu viert sitzt man an einem von mehreren Duellen, am zweiten Tisch heißen die Karten C2.1
      const part = game.part(sample(), seat); const plain = (x) => x?.replace(/\.1$/, '.0'); const list = part.k ? legal.map((a) => ({ ...a, id: plain(a.id), card: plain(a.card) })) : legal;
      const pick = decide({ seat: part.me, level, rng, legal: list, state: part.sub, kern: game, part }); return part.k ? legal[list.findIndex((a) => a.id === pick)].id : pick;
    },
  };
};
