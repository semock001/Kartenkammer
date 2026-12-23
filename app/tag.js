/*
 * Tagesaufgabe: jeden Tag eine Patience und eine Partie gegen die KI, für alle mit denselben Karten.
 * Alles ergibt sich aus dem Datum: Spiel, Regeln, Gegner und der Startwert zum Mischen. Ein Server ist nicht nötig.
 * Gespeichert wird je Tag nur, was man daraus gemacht hat.
 */
import { read, write, saves } from './store.js';
import { makeRng } from '../core/runtime.js';
import { VARIANTS } from './tage.js';

/** Der erste Tag. Ältere Tage gibt es nicht zum Nachholen. */
export const FIRST = '2026-12-01';
const two = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** Mittags, damit die Sommerzeit keinen Tag verschluckt. */
export const dateOf = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const dayNumber = (key) => { const [y, m, d] = key.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
export const shiftDay = (key, n) => { const d = dateOf(key); d.setDate(d.getDate() + n); return dayKey(d); };
export const isDay = (key) => /^\d{4}-\d\d-\d\d$/.test(key || '') && dayKey(dateOf(key)) === key;

/* Jeder Wochentag hat seine Patience, Sonntag zuerst. */
const PATIENCES = [
  { game: 'freecell', options: { zellen: 3 } }, { game: 'solitaer', options: { ziehen: 1 } }, { game: 'pyramide', options: { runden: 3 } }, { game: 'freecell', options: { zellen: 4 } },
  { game: 'spider', options: { farben: 1 } }, { game: 'solitaer', options: { ziehen: 3 } }, { game: 'pyramide', options: { runden: 2 } },
];
/* Die Partien wechseln sich reihum ab. rounds sind Blätter, nicht Durchgänge. */
const PARTIEN = [
  { game: 'offiziersskat', players: 2 }, { game: 'romme', players: 3 }, { game: 'skat', players: 3 }, { game: 'mau-mau', players: 3, rounds: 3 }, { game: 'hearts', players: 4 },
  { game: 'schwimmen', players: 3, options: { leben: 1 } }, { game: 'doppelkopf', players: 4 }, { game: 'gin-rummy', players: 2 }, { game: 'quartett', players: 3 }, { game: 'schafkopf', players: 4 },
  { game: 'blackjack', players: 2, rounds: 5 }, { game: 'schnapsen', players: 2 }, { game: 'praesident', players: 4 }, { game: 'canasta', players: 2 }, { game: 'siebzehn-und-vier', players: 3, rounds: 3 },
  { game: 'sechsundsechzig', players: 2 }, { game: 'luegen', players: 4 }, { game: 'quartett', players: 2, options: { art: 'trumpf', schluss: 15 } },
];
export const KINDS = ['solo', 'tisch'];
const mod = (a, b) => ((a % b) + b) % b;

/**
 * Die Aufgabe eines Tages. kind: solo (Patience) oder tisch (Partie gegen die KI).
 * variant: tools/tage.mjs hat jeden Tag vorab gespielt. Waren die ersten Karten nicht zu schaffen, stehen in tage.js andere.
 */
export function task(key, kind, variant = parseInt(VARIANTS[kind][dayNumber(key) - dayNumber(FIRST)] || '0', 36)) {
  const n = dayNumber(key); const t = kind === 'solo' ? PATIENCES[dateOf(key).getDay()] : PARTIEN[mod(n, PARTIEN.length)];
  return { key, kind, game: t.game, players: t.players || 1, rounds: t.rounds || 1, options: t.options || {}, seed: `tag ${key} ${t.game}${variant ? ` ${variant}` : ''}` };
}
/** Dieselben Gegner für alle: Figuren mit mittlerer Stärke, jeden Tag anders gereiht. */
export function crewOf(key, players, keys) {
  const rng = makeRng(`crew ${key}`); const list = keys.slice(); for (let i = list.length - 1; i > 0; i--) { const j = rng.int(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return Array.from({ length: players - 1 }, (_, i) => list[i % list.length]);
}

/* --- Was wurde geschafft? { '2026-12-23': { solo: { tries, done, late, points, text }, tisch: { … } } } --- */
export const log = () => read('tag', {});
export const entry = (key, kind, all = log()) => all[key]?.[kind] || null;
function change(key, kind, fn) { const all = log(); const day = all[key] || (all[key] = {}); day[kind] = fn(day[kind] || { tries: 0, done: false }); write('tag', all); return day[kind]; }

/** Ein neuer Versuch beginnt. late: Der Tag ist schon vorbei, die Aufgabe wird nachgeholt. */
export function begin(key, kind, today = dayKey()) { const late = key !== today; const e = change(key, kind, (x) => ({ ...x, tries: x.done ? x.tries : x.tries + 1 })); return { key, kind, late, nr: e.tries }; }
/** Ein Versuch ist zu Ende. Es zählt, was zuerst geschafft wurde. Ein besseres Ergebnis danach ersetzt nur Punkte und Text. */
export function finish({ key, kind, late }, { won, points, text }) {
  const first = !entry(key, kind)?.done;
  const e = change(key, kind, (x) => (won ? (x.done && x.points >= points ? x : { ...x, done: true, late: x.done ? x.late : !!late, points, text }) : x));
  return { ...e, first: first && !!won };
}

const kept = (day) => !!day && KINDS.some((k) => day[k]?.done && !day[k].late);
/** Tage in Folge mit mindestens einer rechtzeitig geschafften Aufgabe. Heute darf noch offen sein. */
export function streak(today = dayKey(), all = log()) { let n = 0; let key = kept(all[today]) ? today : shiftDay(today, -1); while (kept(all[key])) { n += 1; key = shiftDay(key, -1); } return n; }
export function bestStreak(all = log()) { let best = 0; for (const key of Object.keys(all)) if (kept(all[key]) && !kept(all[shiftDay(key, -1)])) { let n = 0; let k = key; while (kept(all[k])) { n += 1; k = shiftDay(k, 1); } best = Math.max(best, n); } return best; }
/** Stempel im Kalender: beide (goldener Stern), eine (Rot), nur nachgeholt (Blau) oder nichts. */
export function stamp(key, all = log()) { const day = all[key]; const done = KINDS.filter((k) => day?.[k]?.done); return !done.length ? null : !kept(day) ? 'blau' : done.length === 2 && done.every((k) => !day[k].late) ? 'stern' : 'rot'; }
export function tally(all = log()) {
  const list = Object.values(all).flatMap((d) => KINDS.map((k) => d[k]).filter((e) => e?.done));
  return { done: list.length, first: list.filter((e) => e.tries === 1).length, both: Object.keys(all).filter((k) => stamp(k, all) === 'stern').length, best: bestStreak(all) };
}

/* --- Angefangene Aufgaben liegen getrennt von den eigenen Partien --- */
export const slotOf = (key, kind) => `tag.${key}.${kind}`;
/** Angefangenes, das seit einem Monat niemand angefasst hat, wird weggeräumt. */
export function tidy(today = dayKey()) { const old = shiftDay(today, -31); for (const [key, day] of Object.entries(log())) if (key < old) for (const kind of KINDS) if (day[kind] && !day[kind].done) saves.clear(slotOf(key, kind)); }
