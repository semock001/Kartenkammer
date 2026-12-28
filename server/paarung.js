/*
 * Wer spielt gegen wen, was zählt ein Tisch, wer steht vorn? Reine Rechnung für
 * Turniere und Tischrunden, ohne Uhr und Datenbank. Leute heißen hier nur nach
 * ihrer Nummer (nr), der Zufall kommt von außen (rng: () => 0 … 1).
 *
 * Tischpunkte: 2 für jeden Gegner, der schlechter abschneidet, 1 für jeden, der
 * gleich gut ist. Partner sind keine Gegner, KI-Figuren schon.
 */
export const ABSENT = -1;         // gar nicht erst gekommen
export const DRIFTED = Infinity;  // nicht gegangen, aber überwiegend hat die KI gespielt

/* -------------------------------------------------------- ein Tisch */

/**
 * Ergebnis eines Tischs.
 * @param {object} t
 *   totals  Spielpunkte je Sitz
 *   teams   Team je Sitz oder null
 *   rounds  gespielte Runden
 *   gone    je Sitz null (blieb), ABSENT, die wievielte Person gegangen ist (0, 1, …), oder DRIFTED
 * @returns {{ placement: number[], score: number[], diff: number[] }}
 *   Wer aufgibt, kommt hinter alle, die bleiben, und wer später geht, steht vor denen, die früher gegangen sind.
 */
export function tableResult({ totals, teams = null, rounds = 1, gone = [] }) {
  const left = (i) => gone[i] != null;
  const ahead = (a, b) => (left(a) !== left(b) ? !left(a) : left(a) ? gone[a] > gone[b] : totals[a] > totals[b]);
  const seats = totals.map((_, i) => i);
  const placement = seats.map((me) => 1 + seats.filter((other) => ahead(other, me)).length);
  const rivals = (me) => seats.filter((other) => other !== me && !(teams && teams[me] === teams[other]));
  const score = seats.map((me) => rivals(me).reduce((sum, other) => sum + (placement[me] < placement[other] ? 2 : placement[me] === placement[other] && !left(me) ? 1 : 0), 0));
  const diff = seats.map((me) => {
    const others = rivals(me);
    if (gone[me] === ABSENT || !rounds || !others.length) return 0;
    const value = (totals[me] - others.reduce((sum, i) => sum + totals[i], 0) / others.length) / rounds;
    return left(me) ? Math.min(0, value) : value;   // was die KI für ihn holt, zählt nicht
  });
  return { placement, score, diff };
}

/* ----------------------------------------------------------- Paarungen */

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Was bisher war: wie oft sich zwei begegnet sind, wer schon eine KI am Tisch und wer schon ein Freilos hatte. */
export function past(matches) {
  const met = new Map();
  const bots = new Map();
  const byes = new Set();
  for (const m of matches) {
    const people = m.seats.filter((s) => s.nr != null).map((s) => s.nr);
    if (m.state === 'bye') { byes.add(people[0]); continue; }
    if (people.length < m.seats.length) for (const nr of people) bots.set(nr, (bots.get(nr) || 0) + 1);
    people.forEach((a, i) => people.slice(i + 1).forEach((b) => met.set(pairKey(a, b), (met.get(pairKey(a, b)) || 0) + 1)));
  }
  return { met, bots, byes };
}

/** Wie viele Menschen an jeden Tisch kommen. Fehlende Plätze verteilen sich auf möglichst viele Tische: 7 Leute zu dritt sind 3, 2, 2. */
export function tableSizes(n, size) {
  const tables = Math.ceil(n / size);
  const out = new Array(tables).fill(size);
  for (let missing = tables * size - n, i = tables - 1; missing > 0; missing--, i = i ? i - 1 : tables - 1) out[i] -= 1;
  return out;
}

/** Zweiertische ohne Wiederholung: der Reihe nach den nächsten freien Gegner, mit Zurückgehen, wenn es sonst nicht aufgeht. null, wenn nichts gefunden. */
function pairUp(order, met) {
  const out = [];
  const taken = new Set();
  let steps = 20000;   // reicht für 200 Leute weit, und eine Suche ohne Ende gibt es nicht
  const next = (from) => {
    let i = from;
    while (i < order.length && taken.has(order[i])) i++;
    if (i === order.length) return true;
    const a = order[i];
    taken.add(a);
    for (let j = i + 1; j < order.length; j++) {
      const b = order[j];
      if (taken.has(b) || met.has(pairKey(a, b))) continue;
      if (--steps < 0) break;
      taken.add(b); out.push([a, b]);
      if (next(i + 1)) return true;
      taken.delete(b); out.pop();
    }
    taken.delete(a);
    return false;
  };
  return next(0) ? out : null;
}

/**
 * Verteilt Leute auf Tische: order ist die Rangfolge (der Erste sitzt am ersten Tisch), Nachbarn darin spielen
 * möglichst zusammen, Wiederholungen werden vermieden, soweit es geht.
 * Liefert je Tisch die Nummern; was bis zur Tischgröße fehlt, sind KI-Figuren.
 */
export function seatTables(order, size, { met = new Map(), bots = new Map() } = {}, rng = Math.random) {
  const sizes = tableSizes(order.length, size);
  if (size === 2) {
    // Bei ungerader Zahl spielt der Letzte, der noch keine KI hatte, gegen sie
    const fewest = Math.min(...order.map((nr) => bots.get(nr) || 0));
    const single = order.length % 2 ? order.findLast((nr) => (bots.get(nr) || 0) === fewest) : null;
    const pairs = pairUp(order.filter((nr) => nr !== single), met);
    if (pairs) return single == null ? pairs : [...pairs, [single]];
  }

  const place = new Map(order.map((nr, i) => [nr, i]));
  const repeat = 4 * order.length * size * size;   // eine Wiederholung ist immer schlimmer als jeder Rangunterschied
  const cost = (table) => {
    let sum = 0;
    for (let i = 0; i < table.length; i++) {
      if (table.length < size) sum += (bots.get(table[i]) || 0) * repeat * 0.1;
      for (let j = i + 1; j < table.length; j++) sum += Math.abs(place.get(table[i]) - place.get(table[j])) + repeat * (met.get(pairKey(table[i], table[j])) || 0) ** 2;
    }
    return sum;
  };
  const improve = (tables) => {
    const costs = tables.map(cost);
    for (let pass = 0; pass < 20; pass++) {
      let better = false;
      for (let a = 0; a < tables.length; a++) {
        for (let i = 0; i < tables[a].length && costs[a] >= repeat * 0.1; i++) {
          let best = null;
          for (let b = 0; b < tables.length; b++) {
            if (b === a) continue;
            for (let j = 0; j < tables[b].length; j++) {
              const swap = () => { [tables[a][i], tables[b][j]] = [tables[b][j], tables[a][i]]; };
              swap();
              const now = [cost(tables[a]), cost(tables[b])];
              swap();
              const gain = costs[a] + costs[b] - now[0] - now[1];
              if (gain > 1e-9 && (!best || gain > best.gain)) best = { gain, b, j, now };
            }
          }
          if (!best) continue;
          [tables[a][i], tables[best.b][best.j]] = [tables[best.b][best.j], tables[a][i]];
          [costs[a], costs[best.b]] = best.now;
          better = true;
        }
      }
      if (!better) break;
    }
    return { tables, sum: costs.reduce((x, y) => x + y, 0) };
  };
  const deal = (list) => { let at = 0; return sizes.map((n) => list.slice(at, at += n)); };
  let best = improve(deal(order));
  // Bleibt eine Wiederholung, hilft oft ein anderer Anfang
  for (let tries = Math.min(30, Math.floor(1500 / order.length)); tries > 0 && best.sum >= repeat; tries--) {
    const again = improve(deal(shuffled(order, rng)));
    if (again.sum < best.sum) best = again;
  }
  return best.tables.sort((a, b) => Math.min(...a.map((nr) => place.get(nr))) - Math.min(...b.map((nr) => place.get(nr))));
}

export function shuffled(list, rng) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** Jeder gegen jeden im Kreisverfahren: Einer bleibt sitzen, die anderen rücken weiter. leg zählt ab 1. */
export function allPairs(order, leg) {
  const list = order.length % 2 ? [...order, null] : order;
  const rest = list.slice(1);
  const turn = (leg - 1) % rest.length;
  const ring = [list[0], ...rest.slice(turn), ...rest.slice(0, turn)];
  return ring.slice(0, ring.length / 2).map((a, i) => [a, ring[ring.length - 1 - i]].filter((nr) => nr != null)).filter((t) => t.length);
}
export const allLegs = (n) => (n % 2 ? n : n - 1);

/* ---------------------------------------------------------------- K.-o. */

/** So viele kommen von einem Tisch weiter: die obere Hälfte, aber nie alle, sonst endete es nicht. */
const through = (size, people) => Math.max(1, Math.min(Math.floor(size / 2), people - 1));

/** Tische eines K.-o.-Durchgangs. Zu zweit bekommt bei ungerader Zahl einer ein Freilos, zuerst wer noch keins hatte (bestes Los). */
export function knockout(order, size, before, rng) {
  if (size > 2) return { tables: seatTables(order, size, before, rng), bye: null };
  const bye = order.length % 2 ? order.find((nr) => !before.byes.has(nr)) ?? order[0] : null;
  const rest = order.filter((nr) => nr !== bye);
  return { tables: Array.from({ length: rest.length / 2 }, (_, i) => rest.slice(2 * i, 2 * i + 2)), bye };
}

/** Durchgänge, bis ein Tisch übrig ist. */
export function knockoutLegs(n, size) {
  let legs = 1;
  for (let left = n; left > size; legs++) left = size === 2 ? Math.ceil(left / 2) : tableSizes(left, size).reduce((sum, people) => sum + through(size, people), 0);
  return legs;
}

/** Wer weiterkommt. Bei Gleichstand entscheidet das bessere (kleinere) Los, eine KI kommt nie weiter und wer gar nicht da war auch nicht. */
export function winners(match, lots) {
  const people = match.seats.map((s, i) => ({ ...s, place: match.placement[i] })).filter((s) => s.nr != null);
  return people.filter((s) => s.gone !== 'absent').sort((a, b) => a.place - b.place || lots.get(a.nr) - lots.get(b.nr)).slice(0, through(match.seats.length, people.length)).map((s) => s.nr);
}

/* ----------------------------------------------------------- Rangfolge */

const round = (n, digits) => Math.round(n * 10 ** digits) / 10 ** digits;

/**
 * Tabelle eines Turniers.
 * @param {{ nr, lot, outLeg? }[]} people   outLeg: Durchgang, in dem jemand im K.-o. ausgeschieden ist
 * @param {object[]} matches   beendete Begegnungen: { state, seats:[{ nr, gone? } | { ai }], placement, score, diff, teams?, final? }
 * @param {boolean} ko
 * @returns {{ nr, points, diff, buchholz, played }[]}  der Beste zuerst
 */
export function ranking(people, matches, ko = false) {
  const rows = new Map(people.map((p) => [p.nr, { nr: p.nr, lot: p.lot ?? Infinity, reach: ko ? p.outLeg ?? Infinity : 0, final: 0, points: 0, diff: 0, buchholz: 0, played: 0, rivals: [] }]));
  for (const m of matches) {
    if (m.state !== 'done') continue;
    m.seats.forEach((s, i) => {
      const row = rows.get(s.nr);
      if (!row) return;
      row.points += m.score[i];
      row.diff += m.diff[i];
      if (s.gone !== 'absent') row.played += 1;
      if (ko && m.final) row.final = m.placement[i];
      m.seats.forEach((other, j) => { if (j !== i && other.nr != null && !(m.teams && m.teams[i] === m.teams[j])) row.rivals.push(other.nr); });
    });
  }
  const list = [...rows.values()];
  for (const row of list) { row.diff = round(row.diff, 2); row.buchholz = row.rivals.reduce((sum, nr) => sum + (rows.get(nr)?.points ?? 0), 0); }
  list.sort((a, b) => (b.reach === a.reach ? 0 : b.reach > a.reach ? 1 : -1) || a.final - b.final || b.points - a.points || b.diff - a.diff || b.buchholz - a.buchholz
    || (a.lot === b.lot ? a.nr - b.nr : a.lot < b.lot ? -1 : 1));
  return list.map(({ nr, points, diff, buchholz, played }) => ({ nr, points, diff, buchholz, played }));
}
