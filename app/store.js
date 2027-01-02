/* Gespeicherte Einstellungen, Spielstände und Statistik. Alles bleibt auf dem Gerät. */
import { Emitter } from './dom.js';
import { LANGS } from './sprache.js';

const KEY = 'kartenkammer.';
const memory = new Map();
export function read(name, fallback) {
  try { const v = localStorage.getItem(KEY + name); return v == null ? (memory.get(name) ?? fallback) : JSON.parse(v); } catch { return memory.get(name) ?? fallback; }
}
export function write(name, value) {
  memory.set(name, value);
  try { if (value === undefined) localStorage.removeItem(KEY + name); else localStorage.setItem(KEY + name, JSON.stringify(value)); } catch { /* privater Modus: bleibt im Speicher */ }
}

const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** Erste Sprache des Geräts, die es hier gibt, sonst Englisch. */
export const deviceLanguage = (list = typeof navigator === 'undefined' ? ['de'] : navigator.languages?.length ? navigator.languages : [navigator.language || 'de']) => list.map((l) => String(l).toLowerCase().split('-')[0]).find((l) => LANGS[l]) || 'en';
/** Gibt es die erste Sprache des Geräts hier? Wenn nicht, darf der Browser die Seite übersetzen. Sonst nicht: Chrome machte aus dem Arabischen wieder holpriges Deutsch. */
export const speaksDevice = (first = typeof navigator === 'undefined' ? 'de' : navigator.languages?.[0] || navigator.language || 'de') => !!LANGS[String(first).toLowerCase().split('-')[0]];
const lang = deviceLanguage();
const region = (typeof navigator !== 'undefined' && /-([A-Z]{2})$/.exec(navigator.language || '')?.[1]) || null;

const defaults = {
  lang, name: '', avatar: ['fuchs', 'eule', 'baer', 'frosch', 'hase', 'rabe', 'igel', 'drache'][Math.floor(Math.random() * 8)], country: region,
  sound: 0.6, crt: true, motion: true, pace: 1, help: 'aktiv', tap: touch ? 'two' : 'one',
  text: 0, cards: '', coins: 'messingtaler', hints: true, server: '', online: false, table: 'filz', back: '', shelf: 'live',
};
/** Schriftgröße in drei Stufen: Faktor für alle Texte. Große Überschriften wachsen halb so viel. */
export const TEXT_SIZES = [1, 1.15, 1.3];
export const textScale = () => TEXT_SIZES[settings.text] || 1;
export const events = new Emitter();
export const settings = { ...defaults, ...read('settings', {}) };
write('settings', settings);   // Startbild und Sprache festhalten
export function setSetting(key, value) { settings[key] = value; write('settings', settings); events.emit('settings', key); }

/* --- Spielstände: je Spiel eine laufende Partie --- */
export const saves = {
  get: (game) => read(`save.${game}`, null),
  set: (game, data) => write(`save.${game}`, data),
  clear: (game) => write(`save.${game}`, undefined),
};

/* --- Statistik und lokale Bestenliste --- */
export const stats = {
  get: (game) => read(`stats.${game}`, { games: 0, wins: 0, rounds: 0, best: null, streak: 0, bestStreak: 0, list: [] }),
  record(game, { points, won, rounds, level }) {
    const s = stats.get(game);
    s.games += 1; s.rounds += rounds;
    if (won) { s.wins += 1; s.streak += 1; s.bestStreak = Math.max(s.bestStreak, s.streak); } else s.streak = 0;
    if (s.best == null || points > s.best) s.best = points;
    s.list.push({ points, won, rounds, level, name: settings.name || '', at: Date.now() });
    s.list.sort((a, b) => b.points - a.points);
    s.list = s.list.slice(0, 20);
    write(`stats.${game}`, s);
    return s;
  },
};
export const purse = {
  get: () => read('purse', 100),
  add(n) { const v = Math.max(0, purse.get() + Math.round(n)); write('purse', v); events.emit('purse', v); return v; },
};
/** keepTokens: Der Schlüssel zum Online-Profil bleibt, damit man es später noch löschen kann. */
export function wipe(keepTokens) {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(KEY) && !(keepTokens && k === `${KEY}tokens`)) localStorage.removeItem(k); } catch { /* egal */ }
  memory.clear();
}
