/*
 * Zeitpläne der Turniere: prüft turniere.json und rechnet Termine aus.
 *
 * Reine Rechnung ohne Datei, Datenbank und Uhr. Uhrzeiten im Plan sind Ortszeit
 * („19:00“ bleibt 19:00, auch wenn dazwischen die Uhr umgestellt wird), nach
 * außen gehen nur Zeitstempel in ms UTC.
 *
 *   checkPlans(text, games)       → { plans, problems, hints }
 *   nextDates(plan, from, count)  → [ms]
 *   edition(plan, at)             → { id, opensAt, closesAt, checkinAt, startsAt }
 *   placeTime(ms, zone)           → „So 10.01.2027, 19:00 (UTC+1)“
 *
 * Alle Angaben erklärt docs/SERVER.md, ein Beispiel ist turniere.beispiel.json.
 */
import { HELP, cleanOptions, goalOf, playerCounts, roundChoices, usualPlayers } from '../core/runtime.js';
import { isObject } from './checks.js';

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const DAYS = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6 };
const KINDS = { schweizer: 'swiss', ko: 'ko', jeder: 'all' };
const LOOK_AHEAD = 800;           // Tage, die nach dem nächsten Termin gesucht wird
export const MIN_CLOSE = 48 * HOUR; // Anmeldeschluss frühestens so lange vor Beginn
export const MAX_PLAYERS = 200;
export const MAX_ALL = 12;        // so viele können höchstens jeder gegen jeden spielen
const MAX_PLANS = 50;
const MAX_OPEN = 90 * DAY;

/* ---------------------------------------------------- Ortszeit und UTC */

const formats = new Map();
function localParts(ms, zone) {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formats.set(zone, format);
  }
  const p = {};
  for (const { type, value } of format.formatToParts(ms)) p[type] = Number(value);
  return p;
}

/** So viel geht die Ortszeit in diesem Augenblick vor UTC, in ms. */
function offsetAt(ms, zone) {
  const p = localParts(ms, zone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/**
 * Ortszeit → UTC. wall ist die Ortszeit, als wäre sie UTC. Eine Uhrzeit, die es im Frühjahr nicht gibt (2:30),
 * rückt eine Stunde nach hinten. Gibt es sie im Herbst zweimal, gilt die erste.
 */
function toUtc(wall, zone) {
  const before = offsetAt(wall - DAY, zone);
  const fits = [before, offsetAt(wall + DAY, zone)].map((off) => wall - off).filter((ms) => ms + offsetAt(ms, zone) === wall);
  return fits.length ? Math.min(...fits) : wall - before;
}

const two = (n) => String(n).padStart(2, '0');
/** Ein Termin zum Lesen, mit Ortszeit und ihrem Abstand zu UTC. */
export function placeTime(ms, zone) {
  const p = localParts(ms, zone);
  const day = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()];
  const off = offsetAt(ms, zone) / HOUR;
  return `${day} ${two(p.day)}.${two(p.month)}.${p.year}, ${two(p.hour)}:${two(p.minute)} (UTC${off < 0 ? '−' : '+'}${Math.abs(off)})`;
}

/* ------------------------------------------------------------- Termine */

const monday = (day) => day - ((new Date(day).getUTCDay() + 6) % 7) * DAY;

/** Passt dieser Kalendertag (Mitternacht als UTC) in den Plan? */
function fitsDay(rule, day) {
  const date = new Date(day);
  if (rule.from != null && day < rule.from) return false;
  if (rule.until != null && day > rule.until) return false;
  if (!rule.days.includes(date.getUTCDay())) return false;
  if (rule.weeks > 1 && Math.round((monday(day) - monday(rule.from)) / (7 * DAY)) % rule.weeks) return false;
  if (rule.nth) {
    const inMonth = date.getUTCDate();
    const last = inMonth + 7 > new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    if (!rule.nth.includes(Math.ceil(inMonth / 7)) && !(last && rule.nth.includes(-1))) return false;
  }
  return true;
}

/** Die nächsten Termine ab from (einschließlich), der früheste zuerst. */
export function nextDates({ rule, zone }, from, count = 1) {
  const out = [];
  const add = (wall) => { const ms = toUtc(wall, zone); if (ms >= from && !out.includes(ms)) out.push(ms); };
  if (rule.once) rule.once.forEach(add);
  else {
    const p = localParts(from, zone);
    const today = Date.UTC(p.year, p.month - 1, p.day);
    for (let i = 0; i <= LOOK_AHEAD && out.length < count; i++) if (fitsDay(rule, today + i * DAY)) add(today + i * DAY + rule.time);
  }
  return out.sort((a, b) => a - b).slice(0, count);
}

/** Alles, was an einem Termin feststeht. Die Kennung hängt nur an Plan und Ortszeit: Nach einem Neustart ist es dasselbe Turnier. */
export function edition(plan, at) {
  const p = localParts(at, plan.zone);
  return {
    id: `${plan.id}-${p.year}${two(p.month)}${two(p.day)}-${two(p.hour)}${two(p.minute)}`,
    opensAt: at - plan.opens, closesAt: at - plan.closes, checkinAt: at - plan.checkin, startsAt: at,
  };
}

/* ------------------------------------------------------------- Prüfen */

const UNITS = { stund: HOUR, std: HOUR, h: HOUR, hour: HOUR, tag: DAY, d: DAY, day: DAY, woch: 7 * DAY, week: 7 * DAY };   // ohne Endung
/** „48 Stunden“, „14 Tage“, „2 Wochen“ → ms, sonst null */
function duration(text) {
  const m = /^\s*(\d{1,4})\s*([a-zäöü]+)\.?\s*$/i.exec(typeof text === 'string' ? text : '');
  const unit = m && m[2].toLowerCase().replace(/(en|e|s)$/, '');
  return unit && Object.hasOwn(UNITS, unit) ? Number(m[1]) * UNITS[unit] : null;
}

/** „2027-01-10“ → Mitternacht als UTC, sonst null */
function dayOf(text) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(typeof text === 'string' ? text : '');
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === text ? ms : null;   // 31.02. gibt es nicht
}
/** „19:00“ → ms seit Mitternacht, sonst null */
function timeOf(text) {
  const m = /^(\d{1,2}):(\d\d)$/.exec(typeof text === 'string' ? text : '');
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * HOUR + Number(m[2]) * MINUTE : null;
}

const PLAN_KEYS = ['id', 'aktiv', 'name', 'text', 'spiel', 'regeln', 'hilfe', 'tisch', 'blaetter', 'art', 'durchgaenge', 'plaetze', 'zeit', 'anmeldung', 'einlass', 'pause', 'warten', 'hoechstens'];
const TIME_KEYS = ['zone', 'tage', 'uhr', 'wochen', 'imMonat', 'ab', 'bis', 'einmal'];

/** Ein einzelner Plan. say sammelt Fehler, hint Hinweise. Bei einem Fehler ist das Ergebnis unvollständig und wird nicht benutzt. */
function checkPlan(raw, games, say, hint) {
  const known = (object, keys, where) => {
    for (const key of Object.keys(object)) if (!keys.includes(key)) say(`Die Angabe „${key}“${where} kenne ich nicht. Möglich sind: ${keys.join(', ')}.`);
  };
  const whole = (value, usual, min, max, what) => {
    if (value === undefined && usual !== undefined) return usual;
    if (Number.isInteger(value) && value >= min && value <= max) return value;
    say(`„${what}“ muss eine ganze Zahl von ${min} bis ${max} sein.`);
    return usual ?? min;
  };
  const both = (value, max, what) => {
    const v = typeof value === 'string' ? { de: value, en: value } : value;
    const good = (t) => typeof t === 'string' && t.trim().length > 0 && t.length <= max;
    if (isObject(v) && good(v.de) && (v.en === undefined || good(v.en))) return { de: v.de.trim(), en: (v.en ?? v.de).trim() };
    say(`„${what}“ braucht einen Text je Sprache mit höchstens ${max} Zeichen, z. B. { "de": "…", "en": "…" }.`);
    return null;
  };

  known(raw, PLAN_KEYS, '');
  const plan = { id: raw.id, name: both(raw.name, 60, 'name'), text: raw.text == null ? null : both(raw.text, 500, 'text') };
  if (raw.aktiv !== undefined && typeof raw.aktiv !== 'boolean') say('„aktiv“ ist entweder true oder false.');
  plan.active = raw.aktiv !== false;

  /* Spiel, Regeln, Tisch */
  plan.help = raw.hilfe ?? 'frei';
  if (plan.help !== 'frei' && !HELP.includes(plan.help)) say(`„hilfe“ ist eins davon: frei, ${HELP.join(', ')}.`);
  plan.game = raw.spiel;
  plan.options = raw.regeln ?? {};
  if (!isObject(plan.options)) { say('„regeln“ ist eine Liste in geschweiften Klammern, z. B. { "ramsch": true }. Leer heißt: übliche Regeln.'); plan.options = {}; }
  const manifest = typeof plan.game === 'string' ? games.get(plan.game)?.manifest : null;
  if (!manifest) say(`Das Spiel „${plan.game ?? ''}“ gibt es auf diesem Server nicht. Es gibt: ${[...games.keys()].join(', ')}.`);
  else {
    const given = plan.options;
    plan.options = cleanOptions(manifest, given);
    for (const key of Object.keys(given)) {
      if (!(key in plan.options)) say(`Die Regel „${key}“ gibt es bei ${plan.game} nicht. Alle Regeln stehen in docs/HAUSREGELN.md und in packs/games/${plan.game}/paket.json unter „options“.`);
      else if (plan.options[key] !== given[key]) say(`Die Regel „${key}“ kann nicht den Wert ${JSON.stringify(given[key])} haben, oder sie passt nicht zu den anderen Regeln.`);
    }
    const counts = playerCounts(manifest, plan.options).filter((n) => n > 1);
    if (!counts.length) say(`${plan.game} spielt man allein, das geht nicht als Turnier.`);
    else {
      plan.table = raw.tisch ?? usualPlayers(manifest, plan.options);
      if (!counts.includes(plan.table)) say(`Bei ${plan.game} können ${counts.join(', ')} Leute am Tisch sitzen, „tisch“ ist aber ${JSON.stringify(raw.tisch)}.`);
      const usual = roundChoices(manifest, plan.table).default;
      plan.single = raw.blaetter !== undefined;   // eine genannte Zahl gilt auch bei Spielen, die sonst bis zu einem Punktziel gehen
      plan.rounds = whole(raw.blaetter, usual, 1, 99, 'blaetter');
      if (plan.single && manifest.rounds?.perPlayer && plan.rounds % plan.table) hint(`${plan.rounds} Blätter gehen am Tisch zu ${plan.table}. nicht auf: Nicht alle geben gleich oft. Besser wäre ein Vielfaches von ${plan.table}.`);
      plan.goal = plan.single ? null : goalOf(manifest, plan.options);
    }
  }

  /* Art und Plätze */
  plan.kind = Object.hasOwn(KINDS, String(raw.art)) ? KINDS[raw.art] : null;
  if (!plan.kind) say('„art“ ist eins davon: schweizer, ko, jeder.');
  const places = isObject(raw.plaetze) ? raw.plaetze : {};
  known(places, ['min', 'max'], ' in „plaetze“');
  plan.min = whole(places.min, undefined, 2, MAX_PLAYERS, 'plaetze.min');
  plan.max = whole(places.max, undefined, 2, MAX_PLAYERS, 'plaetze.max');
  if (plan.max < plan.min) say('In „plaetze“ ist „max“ kleiner als „min“.');
  if (plan.kind === 'swiss' || raw.durchgaenge !== undefined) {
    plan.legs = whole(raw.durchgaenge, undefined, 1, 15, 'durchgaenge');
    if (plan.kind === 'ko') say('„durchgaenge“ gibt es bei „ko“ nicht: Es geht, bis ein Tisch übrig ist.');
  } else plan.legs = null;
  if (plan.kind === 'all') {
    if (plan.table !== undefined && plan.table !== 2) say('„jeder“ (jeder gegen jeden) geht nur mit „tisch“: 2.');
    if (plan.max > MAX_ALL) hint(`Jeder gegen jeden geht mit höchstens ${MAX_ALL} Leuten. Melden sich mehr an, wird daraus ein Turnier im Schweizer System mit ${plan.legs ?? MAX_ALL - 1} Durchgängen.`);
  }

  /* Ablauf in Minuten */
  plan.checkin = whole(raw.einlass, 30, 5, 240, 'einlass') * MINUTE;
  plan.pause = whole(raw.pause, 3, 0, 60, 'pause') * MINUTE;
  plan.wait = whole(raw.warten, 3, 1, 15, 'warten') * MINUTE;
  plan.longest = whole(raw.hoechstens, 60, 5, 240, 'hoechstens') * MINUTE;

  /* Anmeldung */
  const entry = raw.anmeldung ?? {};
  if (!isObject(entry)) say('„anmeldung“ sieht so aus: { "auf": "14 Tage", "zu": "48 Stunden" }.');
  else {
    known(entry, ['auf', 'zu'], ' in „anmeldung“');
    plan.opens = duration(entry.auf ?? '14 Tage');
    plan.closes = duration(entry.zu ?? '48 Stunden');
    for (const [key, value] of [['auf', plan.opens], ['zu', plan.closes]]) if (value == null) say(`„anmeldung.${key}“ verstehe ich nicht. Schreib es so: "48 Stunden", "14 Tage" oder "2 Wochen". Gemeint ist die Zeit vor dem Beginn.`);
    if (plan.closes != null && plan.closes < MIN_CLOSE) say(`Die Anmeldung muss mindestens 48 Stunden vor Beginn schließen, „anmeldung.zu“ ist aber „${entry.zu}“.`);
    if (plan.opens != null && plan.closes != null && plan.opens <= plan.closes) say('Die Anmeldung schließt, bevor sie öffnet: „anmeldung.auf“ muss länger vor dem Beginn liegen als „anmeldung.zu“.');
    if (plan.opens > MAX_OPEN) say('Die Anmeldung kann höchstens 90 Tage vor Beginn öffnen.');
  }

  /* Termine */
  const time = raw.zeit;
  if (!isObject(time)) { say('„zeit“ fehlt, z. B. { "zone": "Europe/Berlin", "tage": ["so"], "uhr": "19:00" }.'); return plan; }
  known(time, TIME_KEYS, ' in „zeit“');
  plan.zone = time.zone ?? 'Europe/Berlin';
  try { localParts(0, plan.zone); } catch { say(`Die Zeitzone „${time.zone}“ gibt es nicht. Sie heißt zum Beispiel Europe/Berlin oder Europe/Vienna.`); }
  if (time.einmal !== undefined) {
    const extra = ['tage', 'uhr', 'wochen', 'imMonat', 'ab', 'bis'].filter((k) => time[k] !== undefined);
    if (extra.length) say(`„einmal“ steht für sich, dazu passt „${extra[0]}“ nicht.`);
    const list = Array.isArray(time.einmal) && time.einmal.length && time.einmal.length <= 200 ? time.einmal : [];
    if (!list.length) say('„einmal“ ist eine Liste von Terminen, z. B. ["2027-01-10 19:00"].');
    plan.rule = { once: list.map((text) => {
      const [date, clock, more] = String(text).split(' ');
      const day = dayOf(date); const at = timeOf(clock);
      if (day == null || at == null || more !== undefined) say(`Den Termin „${text}“ verstehe ich nicht. Er sieht so aus: "2027-01-10 19:00".`);
      return day + at;
    }) };
    return plan;
  }
  const rule = { days: [], time: timeOf(time.uhr), from: null, until: null, weeks: whole(time.wochen, 1, 1, 52, 'zeit.wochen'), nth: null };
  if (rule.time == null) say('„zeit.uhr“ fehlt oder ist keine Uhrzeit. Sie sieht so aus: "19:00".');
  if (!Array.isArray(time.tage) || !time.tage.length) say('„zeit.tage“ ist eine Liste von Wochentagen, z. B. ["fr", "so"].');
  else {
    for (const d of time.tage) {
      const n = Object.hasOwn(DAYS, String(d).toLowerCase()) ? DAYS[String(d).toLowerCase()] : null;
      if (n == null) say(`Den Wochentag „${d}“ kenne ich nicht. Möglich sind: mo, di, mi, do, fr, sa, so.`); else rule.days.push(n);
    }
  }
  for (const [key, field] of [['ab', 'from'], ['bis', 'until']]) {
    if (time[key] == null) continue;
    rule[field] = dayOf(time[key]);
    if (rule[field] == null) say(`„zeit.${key}“ ist kein Datum. Es sieht so aus: "2027-01-03".`);
  }
  if (rule.from != null && rule.until != null && rule.until < rule.from) say('„zeit.bis“ liegt vor „zeit.ab“.');
  if (rule.weeks > 1 && time.ab == null) say(`Für „zeit.wochen“: ${rule.weeks} braucht es „zeit.ab“, damit klar ist, von welcher Woche an gezählt wird.`);
  if (time.imMonat !== undefined) {
    rule.nth = [time.imMonat].flat();
    if (!rule.nth.length || !rule.nth.every((n) => [1, 2, 3, 4, -1].includes(n))) say('„zeit.imMonat“ sagt, der wievielte dieser Wochentage im Monat gemeint ist: 1, 2, 3, 4 oder -1 für den letzten.');
    if (rule.weeks > 1) say('„zeit.wochen“ und „zeit.imMonat“ gehen nicht zusammen.');
  }
  plan.rule = rule;
  return plan;
}

/** „… in JSON at position 71 (line 5 column 3)“ → ein Satz, mit dem man die Stelle findet */
function jsonProblem(error) {
  const at = /line (\d+) column (\d+)/.exec(error.message);
  return `Die Datei ist kein gültiges JSON${at ? `, die Stelle ist Zeile ${at[1]}, Zeichen ${at[2]}` : ''}. Meistens fehlt dort oder in der Zeile davor ein Komma oder Anführungszeichen, oder nach dem letzten Eintrag steht eins zu viel.`;
}

/**
 * Prüft die ganze Datei.
 * @param {string} text   Inhalt von turniere.json
 * @param {Map} games     id → { manifest }, die Spiele dieses Servers
 * @returns {{ plans: object[], problems: string[], hints: string[] }}  Mit einem Fehler (problems) gilt nichts davon.
 */
export function checkPlans(text, games) {
  const problems = [];
  const hints = [];
  let file;
  try { file = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (error) { return { plans: [], problems: [jsonProblem(error)], hints }; }   // manche Editoren setzen ein unsichtbares Zeichen davor
  const list = isObject(file) ? file.zeitplaene : null;
  if (!Array.isArray(list)) return { plans: [], problems: ['In der Datei fehlt die Liste „zeitplaene“: { "zeitplaene": [ … ] }.'], hints };
  if (list.length > MAX_PLANS) problems.push(`Mehr als ${MAX_PLANS} Zeitpläne gehen nicht.`);
  const plans = list.slice(0, MAX_PLANS).map((raw, i) => {
    const label = `Zeitplan ${typeof raw?.id === 'string' ? `„${raw.id.slice(0, 40)}“` : `Nummer ${i + 1}`}: `;
    const say = (t) => problems.push(label + t);
    if (!isObject(raw)) { say('Das ist kein Eintrag in geschweiften Klammern.'); return null; }
    if (typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(raw.id)) say('„id“ ist ein kurzer Name aus kleinen Buchstaben ohne Umlaute, Ziffern und Bindestrichen, z. B. "skat-sonntag".');
    else if (list.findIndex((other) => other?.id === raw.id) < i) say('Diese „id“ ist schon vergeben.');
    return checkPlan(raw, games, say, (t) => hints.push(label + t));
  });
  return { plans: problems.length ? [] : plans, problems, hints };
}
