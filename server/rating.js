/*
 * Elo-Wertung für Tische mit beliebig vielen Plätzen (docs/PROTOKOLL.md).
 * Jeder wird mit jedem anderen einzeln verglichen; K wird durch die Zahl der
 * Gegner geteilt. Reine Rechnung ohne Datenbank.
 */
export const START_RATING = 1000;
export const K = 24;
/** Feste Werte der KI-Stufen 1 bis 3. */
export const AI_RATING = { 1: 850, 2: 1050, 3: 1250, 4: 1450 };

export const expected = (mine, theirs) => 1 / (1 + 10 ** ((theirs - mine) / 400));

/**
 * @param {{rating:number, place:number, team?:number}[]} seats  Platz 1 ist der beste
 * @returns {number[]} neue Werte in derselben Reihenfolge (nicht gerundet)
 */
export function rate(seats) {
  const partner = (a, b) => a.team != null && a.team === b.team;   // Partner spielen nicht gegeneinander
  return seats.map((me, i) => {
    const k = K / Math.max(1, seats.filter((s, j) => j !== i && !partner(me, s)).length);
    let delta = 0;
    seats.forEach((other, j) => {
      if (i === j || partner(me, other)) return;
      const score = me.place < other.place ? 1 : me.place > other.place ? 0 : 0.5;
      delta += score - expected(me.rating, other.rating);
    });
    return me.rating + k * delta;
  });
}

/**
 * Plätze aus den Punkten. Gleichstand teilt sich den Platz, wer gegangen ist,
 * kommt hinter alle anderen.
 */
export function placements(points, left = []) {
  const ahead = (a, b) => (!!left[a] !== !!left[b] ? !left[a] : !left[a] && points[a] > points[b]);
  return points.map((_, me) => 1 + points.filter((__, other) => ahead(other, me)).length);
}
