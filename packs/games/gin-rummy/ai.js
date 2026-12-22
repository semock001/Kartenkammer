/*
 * KI für Gin Rommé. Stufe 1 hält nur den Rest klein und verschätzt sich dabei. Stufe 2 achtet
 * zusätzlich darauf, was der Gegner von der Ablage genommen und liegen gelassen hat. Stufe 3 rechnet
 * jede denkbare nächste Karte durch (in Messungen war das mehr wert als Vorsicht beim Abwerfen).
 * Vor dem Klopfen denkt sie sich viele mögliche Gegnerblätter aus und schätzt, ob Weiterspielen
 * mehr bringt. Die Zugabe von 4 Punkten gleicht aus, dass sie beim Durchspielen einfacher spielt.
 *
 * Karten sind Zahlen: Farbe × 13 + Höhe (Ass 0 … König 12). Eine Hand ist je Farbe ein Bitmuster.
 */
export default (kit) => {
  const SUITS = 'CHSD'; const RANKS = 'A23456789TJQK';
  const num = (id) => SUITS.indexOf(id[0]) * 13 + RANKS.indexOf(id[1]); const id = (c) => `${SUITS[(c / 13) | 0]}${RANKS[c % 13]}.0`;
  const VAL = Array.from({ length: 52 }, (_, c) => Math.min(10, (c % 13) + 1));

  /** Übrige Punkte der Hand (Liste von Zahlen), ohne skip und mit extra. */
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
  function look(state, seat) {
    const you = 1 - seat; const hand = state.hands[seat].map(num); const pile = state.pile.map(num); const theirs = state.known[you].map(num);
    const seen = new Set([...hand, ...pile, ...theirs]); const unseen = []; for (let c = 0; c < 52; c++) if (!seen.has(c)) unseen.push(c);
    return { hand, pile, theirs, unseen, refused: state.refused[you].map(num), size: state.hands[you].length, limit: state.limit, stock: state.stock.length, draws: state.draws };
  }

  /** Wie sehr hilft die Karte dem Gegner? Zählt, welche Kombinationen er damit fertig hätte. */
  function danger(w, card) {
    const s = (card / 13) | 0; const r = card % 13; const have = new Set(w.theirs); const free = new Set(w.unseen); const p = w.size / Math.max(w.size, w.unseen.length);
    const odds = (c) => (have.has(c) ? 1 : free.has(c) ? p : 0); let sum = 0;
    const others = [0, 1, 2, 3].filter((x) => x !== s).map((x) => odds(x * 13 + r)); sum += others[0] * others[1] + others[0] * others[2] + others[1] * others[2];
    for (let from = r - 2; from <= r; from++) if (from >= 0 && from + 2 < 13) { let q = 1; for (let k = from; k < from + 3; k++) if (k !== r) q *= odds(s * 13 + k); sum += q; }
    for (const x of w.refused) if (x % 13 === r || (((x / 13) | 0) === s && Math.abs((x % 13) - r) === 1)) sum *= 0.7;   // Nachbarn hat er schon verschmäht
    return sum;
  }
  /** Wie gut steht eine Zehnerhand da? Kleiner ist besser: Rest jetzt und im Schnitt nach der nächsten Karte. */
  function outlook(game, w, hand, deep) {
    const now = rest(game, hand); if (!deep) return now; let sum = 0;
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
  function shed(game, hand, not) { let best = -1; let low = 1e9; for (const c of hand) { if (c === not) continue; const v = rest(game, hand, c) - VAL[c] * 0.04 + near(hand, c) * 0.9; if (v < low) { low = v; best = c; } } return best; }
  const near = (hand, c) => { let n = 0; for (const x of hand) if (x !== c && (x % 13 === c % 13 || (((x / 13) | 0) === ((c / 13) | 0) && Math.abs(x - c) < 3))) n++; return n; };
  /** Ergebnis in Punkten aus Sicht des Klopfers. Beim Anlegen genügt hier eine Schätzung. */
  function settle(game, mine, theirs) {
    const a = rest(game, mine); const b = rest(game, theirs); if (a === 0) return 25 + b;
    let c = b; if (b) { const melds = game.arrange(mine.map(id)).melds; c = game.layOff(theirs.map(id), melds).left; }
    return c <= a ? -(25 + a - c) : c - a;
  }
  /** Spielt die Runde ab hier zu Ende. me hat gerade abgelegt, der Gegner ist dran. */
  function playout(game, w, mine, theirs, up, rng) {
    const pool = w.unseen.filter((c) => !theirs.includes(c)); for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    const hands = [mine.slice(), theirs.slice()]; let who = 1; let top = up; let stock = Math.min(w.stock, pool.length);
    for (let n = 0; n < 40 && stock > 2; n++) {
      const h = hands[who]; const now = rest(game, h); let card; let taken = -1;
      if (top >= 0 && after(game, h, top, true) < now - 3) { card = top; taken = top; } else { card = pool[--stock]; if (card === undefined) break; }
      h.push(card); const d = shed(game, h, taken); h.splice(h.indexOf(d), 1); top = d; const left = rest(game, h);
      if (left <= w.limit) { const v = settle(game, h, hands[1 - who]); return who === 0 ? v : -v; }
      who = 1 - who;
    }
    return 0;
  }

  return {
    choose({ seat, level = 2, rng, legal, sample, game }) {
      const has = (x) => legal.some((a) => a.id === x); if (has('gross')) return 'gross';
      const state = sample(); const w = look(state, seat); const { hand } = w;

      /* Ziehen: Lohnt die offene Karte? */
      if (has('nehmen') || has('ablage') || has('stapel')) {
        const yes = has('nehmen') ? 'nehmen' : 'ablage'; const no = has('passen') ? 'passen' : 'stapel'; if (!has(yes)) return no;
        const top = w.pile.at(-1); const now = rest(game, hand); const then = after(game, hand, top, true);
        if (level === 1) return then < now - 2 || (then < now && rng() < 0.5) ? yes : no;
        const joins = rest(game, hand, -1, top) - now < 0;                          // steckt sie danach in einer Kombination?
        if (then <= w.limit && then < now && (joins || then <= 5)) return yes;
        if (joins) return yes;
        let sum = 0; for (const u of w.unseen) sum += Math.min(now, after(game, hand, u)); const stock = sum / Math.max(1, w.unseen.length);
        return then < stock - (level > 2 ? 1.5 : 6) ? yes : no;
      }

      /* Ablegen oder klopfen */
      const plays = legal.filter((a) => a.card).map((a) => num(a.card)); const knock = has('klopfen') && game.knockWith(state, seat);
      if (knock && knock.left === 0) return 'klopfen';
      if (level === 1) {
        if (knock && rng() < 0.85) return 'klopfen'; let best = plays[0]; let low = 1e9;
        for (const c of plays) { const v = rest(game, hand, c) + rng() * 5; if (v < low) { low = v; best = c; } } return `ab:${id(best)}`;
      }
      let best = plays[0]; let low = 1e9; const deep = level > 2;
      for (const c of plays) {
        const ten = hand.filter((x) => x !== c); const v = outlook(game, w, ten, deep) + (deep ? 0 : danger(w, c) * 6) - VAL[c] * 0.05; if (v < low) { low = v; best = c; }
      }
      if (!knock) return `ab:${id(best)}`;
      if (!deep) return knock.left <= 10 && (w.draws < 14 || knock.left <= 5) ? 'klopfen' : `ab:${id(best)}`;

      // Klopfen oder weiter? Beides an denselben gedachten Gegnerblättern messen
      const mine = hand.filter((c) => id(c) !== knock.card); const stay = hand.filter((c) => c !== best); let a = 0; let b = 0; let n = 0; const end = performance.now() + 220;
      for (; n < 160 && (n < 24 || performance.now() < end); n++) { const theirs = guess(game, w, rng, 10); a += settle(game, mine, theirs); b += playout(game, w, stay, theirs, best, rng); }
      return a / n >= b / n + 4 ? 'klopfen' : `ab:${id(best)}`;
    },
  };
};
