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

/* --- Der erste Plan, bis Ende 2026. Er bleibt genau so stehen, sonst passten angefangene und geschaffte Tage nicht mehr. --- */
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

/* --- Seit 2027 kommen alle 50 Spiele dran --- */
export const PLAN = '2027-01-01';
/* Vier Wochen Patiencen, jede Zeile beginnt am Sonntag. Alle gehen sicher auf: Das prüft der Löser beim Geben, beim großen Spider tools/tage.mjs. */
const VIERWOCHEN = [
  ['solitaer'], ['freecell'], ['pyramide', { runden: 2 }], ['solitaer', { ziehen: 3 }], ['spider', { art: 'klein' }], ['freecell', { art: 'eightoff' }], ['spider'],
  ['pyramide', { art: 'giza' }], ['solitaer', { anlegen: 'andere' }], ['freecell', { zellen: 3 }], ['spider', { art: 'skorpion' }], ['solitaer', { durchgaenge: 3 }], ['pyramide', { reihen: 8 }], ['solitaer', { art: 'doppelt' }],
  ['freecell', { art: 'seahaven' }], ['pyramide'], ['spider', { art: 'klein', farben: 2 }], ['solitaer', { art: 'neun' }], ['freecell', { art: 'pinguin' }], ['solitaer', { ziehen: 321 }], ['spider'],
  ['solitaer', { leer: true }], ['freecell', { art: 'baker' }], ['pyramide', { runden: 1, zelle: true }], ['spider', { art: 'skorpion' }], ['freecell', { leer: 'koenig' }], ['solitaer', { anlegen: 'farbe' }], ['pyramide', { ziehen: 3 }],
].map(([game, options = {}]) => ({ game, options }));
/* Partien: [Spiel, Spieler, Runden, Regeln, mögliche Zusatzaufgaben (feats des Spiels), Ziel]. Runden und Regeln so, dass es ungefähr 5 bis 15 Minuten dauert.
   Zwischen zwei Spielen mit Reizen oder Ansagen liegt immer etwas anderes, zwischen zwei Kinderspielen auch. Mit 41 Einträgen für sechs Tage trifft jedes Spiel mit der Zeit jeden Wochentag. */
const P = ([game, players, rounds, options, extras, aim]) => ({ game, players, rounds, options, extras: extras.split(' '), aim });
const WERKTAGS = [
  ['romme', 3, 2, {}, 'zuerst hundert kalt joker'], ['quartett', 3, 2, {}, 'riecher haelfte'], ['skat', 3, 4, {}, 'schneider hand grand'], ['pisti', 2, 3, {}, 'zwei schatz bube'], ['mau-mau', 3, 5, {}, 'ohne weit bube'], ['belote', 4, 4, {}, 'capot belote dedans klar'],
  ['krieg', 2, 1, { hand: 3, schluss: 30 }, 'ass doppelt'], ['gin-rummy', 2, 4, {}, 'gin unter fast vierzig'], ['praesident', 4, 3, {}, 'dreimal vorsprung vierling'], ['oh-hell', 4, 7, {}, 'einzig null dreimal'], ['blackjack', 2, 4, {}, 'teilen ungeschlagen doppelt fuenf', 'plus'], ['schlafmuetze', 4, 9, { tempo: 'ruhig' }, 'zweimal vierling', 'vorn'],
  ['offiziersskat', 2, 3, {}, 'schneider hundert kontra'], ['durak', 3, 2, { wertung: 'platz' }, 'sauber festung haufen mauer', 'vorn'], ['euchre', 4, 7, {}, 'vier durchmarsch blamage'], ['go-fish', 3, 2, { blatt: 32 }, 'netz brocken angler'], ['cribbage', 2, 5, {}, 'zwoelf krippe anlegen'], ['briscola', 2, 2, {}, 'asse klar'],
  ['speed', 2, 3, { tempo: 'ruhig' }, 'acht ueberrannt vier'], ['schafkopf', 4, 4, {}, 'solo wenz schneider ruf'], ['paare-finden', 2, 2, { karten: 24 }, 'fuenfer lauf'], ['hearts', 4, 3, {}, 'stichlos gruss mond'], ['siebzehn-und-vier', 3, 3, {}, 'bank treffer feuer', 'plus'], ['watten', 4, 6, {}, 'nullzu erhoeht hoch'],
  ['dou-dizhu', 3, 3, {}, 'bombe bauer gutsherr'], ['schwarzer-peter', 4, 2, { wertung: 'platz' }, 'los lockvogel nerven', 'vorn'], ['schnapsen', 2, 5, {}, 'zu stichlos vierzig'], ['schwimmen', 3, 1, {}, 'trocken drilling voll'], ['palace', 3, 2, { wertung: 'platz' }, 'federleicht hellseher vierling turm', 'vorn'], ['spades', 4, 3, {}, 'nil viel genau gesetzt'],
  ['quartett', 3, 3, { art: 'trumpf', schluss: 15 }, 'siegeszug herde'], ['scopa', 2, 3, {}, 'vier karo drei gold'], ['luegen', 4, 2, {}, 'ehrlich nie frech spuernase'], ['whist', 4, 3, {}, 'elf selbst neun'], ['baccarat', 2, 1, { coups: 10 }, 'gleich neun plus', 'plus'], ['katz-und-maus', 2, 1, { vorrat: 13 }, 'abgehaengt fuenf handarbeit drei'],
  ['sechsundsechzig', 2, 5, {}, 'zu stichlos vierzig'], ['texas-holdem', 4, 1, { blaetter: 20, guthaben: 100 }, 'strasse allin', 'plus'], ['fan-tan', 4, 4, {}, 'zwei glatt voll'], ['briscola', 4, 2, {}, 'hundert klar asse'], ['mau-mau', 4, 2, { art: 'letzter' }, ''],
].map(P);
/* Am Samstag ist Zeit für die großen Spiele. */
const SAMSTAGS = [
  ['doppelkopf', 4, 4, {}, 'karlchen doppelkopf keine60 fuchs'], ['canasta', 2, 2, {}, 'rein schluss'], ['bridge', 4, 4, {}, 'vollspiel abwehr genau'], ['piquet', 2, 4, { partie: 'club' }, 'dreifach quinte kapott'],
  ['tarock', 4, 3, {}, 'pagat trull rufer'], ['binokel', 3, 3, {}, 'hoch familie gebremst'], ['tarot', 4, 3, {}, 'oudlers gefangen spieler'], ['jass', 4, 4, {}, 'match hundert stoeck satt'],
].map(P);
function planned(key, kind) {
  const n = dayNumber(key); const day = dateOf(key).getDay(); if (key < PLAN) return kind === 'solo' ? PATIENCES[day] : PARTIEN[mod(n, PARTIEN.length)];
  const d = n - dayNumber(PLAN); if (kind === 'solo') return VIERWOCHEN[(d + 5) % 28];   // der 1.1.2027 ist ein Freitag
  const before = Math.floor((d + 5) / 7); return day === 6 ? SAMSTAGS[before % SAMSTAGS.length] : WERKTAGS[(d - before) % WERKTAGS.length];   // before: so viele Samstage sind schon vorbei
}
export const KINDS = ['solo', 'tisch'];
const mod = (a, b) => ((a % b) + b) % b;
/* Manche Spiele haben zu viel Glück oder zu oft Gleichstand für „Gewinne“. Dann steht das Ziel bei der Aufgabe. */
export const AIMS = {
  plus: { de: 'am Ende mehr Münzen als zu Beginn', en: 'finish with more coins than you started with' },
  vorn: { de: 'am Ende ist niemand besser als du', en: 'nobody does better than you in the end' },
};

/**
 * Die Aufgabe eines Tages. kind: solo (Patience) oder tisch (Partie gegen die KI).
 * variant: tools/tage.mjs hat jeden Tag vorab gespielt. Waren die ersten Karten nicht zu schaffen, stehen in tage.js andere.
 * extra: Zusatzaufgabe, ein Erfolg des Spiels (feats). Es gibt sie nur, wenn er beim Prüfen mit genau diesen Karten gelungen ist. Danach (nach dem letzten geprüften Tag) gibt es keine.
 */
export function task(key, kind, variant = charOf(key, kind)) {
  const t = planned(key, kind); const z = kind === 'tisch' && key >= PLAN ? charOf(key, 'zusatz') : 0;
  return { key, kind, game: t.game, players: t.players || 1, rounds: t.rounds || 1, options: t.options || {}, seed: `tag ${key} ${t.game}${variant ? ` ${variant}` : ''}`, aim: t.aim || null, extra: (z && t.extras[z - 1]) || null };
}
const charOf = (key, list) => parseInt(VARIANTS[list]?.[dayNumber(key) - dayNumber(FIRST)] || '0', 36);
/** Was tools/tage.mjs als Zusatzaufgabe ausprobiert. */
export const extrasOf = (key) => (planned(key, 'tisch').extras || []).filter(Boolean);
/** Ist die Aufgabe geschafft? totals und teams vom Tisch, winners aus der letzten Runde. */
export function reached(t, { me = 0, totals, winners = [], teams = null }) {
  if (t.aim === 'plus') return totals[me] > 0;
  const top = Math.max(...totals); if (t.aim === 'vorn') return totals[me] === top;
  if (t.players === 1 || t.rounds === 1) return winners.includes(me);
  return totals[me] === top && totals.every((x, i) => x < top || i === me || (!!teams && teams[i] === teams[me]));
}
/** Dieselben Gegner für alle: Figuren mit mittlerer Stärke, jeden Tag anders gereiht. */
export function crewOf(key, players, keys) {
  const rng = makeRng(`crew ${key}`); const list = keys.slice(); for (let i = list.length - 1; i > 0; i--) { const j = rng.int(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return Array.from({ length: players - 1 }, (_, i) => list[i % list.length]);
}

/* --- Was wurde geschafft? { '2026-12-23': { solo: { tries, done, late, points, text }, tisch: { …, extra: true } } } --- */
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
/** Eine Runde ist zu Ende: Ist die Zusatzaufgabe dabei gelungen? Sie zählt für sich, auch wenn die Partie noch läuft oder verloren geht. true heißt: gerade eben zum ersten Mal. */
export function finishExtra({ key, kind }, feats = []) {
  const { extra } = task(key, kind); if (!extra || !feats?.includes(extra) || entry(key, kind)?.extra) return false;
  change(key, kind, (x) => ({ ...x, extra: true })); return true;
}

const kept = (day) => !!day && KINDS.some((k) => day[k]?.done && !day[k].late);
/** Tage in Folge mit mindestens einer rechtzeitig geschafften Aufgabe. Heute darf noch offen sein. */
export function streak(today = dayKey(), all = log()) { let n = 0; let key = kept(all[today]) ? today : shiftDay(today, -1); while (kept(all[key])) { n += 1; key = shiftDay(key, -1); } return n; }
export function bestStreak(all = log()) { let best = 0; for (const key of Object.keys(all)) if (kept(all[key]) && !kept(all[shiftDay(key, -1)])) { let n = 0; let k = key; while (kept(all[k])) { n += 1; k = shiftDay(k, 1); } best = Math.max(best, n); } return best; }
/** Stempel im Kalender: beide (goldener Stern), eine (Rot), nur nachgeholt (Blau) oder nichts. */
export function stamp(key, all = log()) { const day = all[key]; const done = KINDS.filter((k) => day?.[k]?.done); return !done.length ? null : !kept(day) ? 'blau' : done.length === 2 && done.every((k) => !day[k].late) ? 'stern' : 'rot'; }
export function tally(all = log()) {
  const list = Object.values(all).flatMap((d) => KINDS.map((k) => d[k]).filter((e) => e?.done));
  return { done: list.length, first: list.filter((e) => e.tries === 1).length, both: Object.keys(all).filter((k) => stamp(k, all) === 'stern').length, extra: Object.values(all).filter((d) => d.tisch?.extra).length, best: bestStreak(all) };
}

/* --- Angefangene Aufgaben liegen getrennt von den eigenen Partien --- */
export const slotOf = (key, kind) => `tag.${key}.${kind}`;
/** Angefangenes, das seit einem Monat niemand angefasst hat, wird weggeräumt. */
export function tidy(today = dayKey()) { const old = shiftDay(today, -31); for (const [key, day] of Object.entries(log())) if (key < old) for (const kind of KINDS) if (day[kind] && !day[kind].done) saves.clear(slotOf(key, kind)); }
