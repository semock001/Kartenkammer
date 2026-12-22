/* Prüft und säubert alles, was von außen kommt: Typen, Längen, Namen, Texte, Länder. */
import { fail } from './errors.js';

export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function int(value, min, max, what) {
  if (!Number.isInteger(value) || value < min || value > max) fail('bad-request', `„${what}“ muss eine ganze Zahl von ${min} bis ${max} sein.`, `"${what}" must be an integer from ${min} to ${max}.`);
  return value;
}

export function string(value, max, what) {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) fail('bad-request', `„${what}“ muss ein Text mit höchstens ${max} Zeichen sein.`, `"${what}" must be a text of at most ${max} characters.`);
  return value;
}

/* ---------------------------------------------------------------- Texte */

// Steuerzeichen, unsichtbare und richtungsändernde Zeichen, private Bereiche und
// Zeichen, die wie nichts aussehen (Hangul-Füller, leere Braille-Zelle).
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}\u034F\u115F\u1160\u2800\u3164\uFFA0\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu;
const INVISIBLE_BUT_JOINER = /(?!\u200D)[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}\u115F\u1160\u2800\u3164\uFFA0]/gu;

const tidy = (text, remove) => text
  .normalize('NFKC')
  .replace(/[\s\u2028\u2029]+/gu, ' ')
  .replace(remove, '')
  .replace(/(\p{M}{2})\p{M}+/gu, '$1') // höchstens zwei Akzente übereinander
  .replace(/ {2,}/g, ' ')
  .trim();

/** Freier Chat-Text. Emojis bleiben heil. */
export function chatText(value, max = 200) {
  if (typeof value !== 'string' || value.length > max * 4) fail('bad-request', `Eine Nachricht hat höchstens ${max} Zeichen.`, `A message has at most ${max} characters.`);
  const text = tidy(value, INVISIBLE_BUT_JOINER);
  if (!text) fail('bad-request', 'Die Nachricht ist leer.', 'The message is empty.');
  if ([...text].length > max) fail('bad-request', `Eine Nachricht hat höchstens ${max} Zeichen.`, `A message has at most ${max} characters.`);
  return text;
}

/* ---------------------------------------------------------------- Namen */

const NAME_CHARS = /^[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator} _.\-'’!?&+*()~#]+$/u;

// Kleine Sperrliste für grob beleidigende Namen. ANYWHERE gilt auch mitten im
// Wort, WORDS nur für ganze Wörter, damit echte Namen nicht hängen bleiben.
const ANYWHERE = [
  'hitler', 'himmler', 'goebbels', 'siegheil', 'heilhitler', 'judensau', 'untermensch', 'vergasen',
  'hurensohn', 'hurentochter', 'wichser', 'arschloch', 'arschficker', 'fotze', 'missgeburt', 'schwuchtel',
  'kinderficker', 'kinderschaender', 'vergewaltig', 'nigger', 'faggot', 'motherfucker', 'fuck', 'asshole',
  'whore', 'bitch', 'childporn', 'kinderporno', 'gasthejews',
];
const WORDS = new Set([
  'nazi', 'nazis', 'ss', 'nsdap', 'kkk', 'nutte', 'schlampe', 'hure', 'kanake', 'kanacke', 'neger', 'nigga', 'spast', 'spasti',
  'mongo', 'ficken', 'ficker', 'cunt', 'slut', 'retard', 'rapist', 'pedo', 'paedo', 'kys', 'tranny', 'kike', 'coon', 'muschi', 'pussy',
]);
// Niemand soll sich als Betreiber oder System ausgeben können.
const RESERVED_WORDS = new Set(['admin', 'administrator', 'system', 'server', 'moderator', 'moderation', 'mod', 'betreiber', 'support', 'kartenkammer', 'spielleitung', 'spielleiter', 'root', 'staff']);

const LOOKALIKE = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ѕ: 's', м: 'm', т: 't', к: 'k', н: 'h', в: 'b', ј: 'j', ԁ: 'd', α: 'a', ο: 'o', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ρ: 'p', τ: 't', υ: 'u', ı: 'i', ł: 'l', ø: 'o', đ: 'd', ß: 'ss', æ: 'ae' };
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '!': 'i', '+': 't' };

/** Vereinfachte Schreibweise zum Vergleichen: Kleinbuchstaben ohne Akzente und Ersatzzeichen. */
function fold(name, leet) {
  let out = '';
  for (const ch of name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()) out += LOOKALIKE[ch] ?? (leet ? LEET[ch] : undefined) ?? ch;
  return out;
}

export function isBlocked(name) {
  for (const leet of [false, true]) {
    const folded = fold(name, leet);
    const letters = folded.replace(/[^a-z]/g, '');
    const variants = [letters, letters.replace(/(.)\1{2,}/g, '$1$1'), letters.replace(/(.)\1{2,}/g, '$1')];
    if (ANYWHERE.some((term) => variants.some((v) => v.includes(term)))) return true;
    // Mit Ziffern als Buchstaben nur längere Wörter, sonst träfe es „Anna 55“
    const words = [...folded.split(/[^a-z]+/), letters].filter((w) => !leet || w.length > 3);
    if (words.some((w) => WORDS.has(w) || RESERVED_WORDS.has(w))) return true;
  }
  return /1488/.test(name);
}

/** Säubert einen Namen oder bricht mit name-invalid ab. */
export function cleanName(value, { min = 2, max = 20 } = {}) {
  if (typeof value !== 'string' || value.length > 200) fail('name-invalid');
  const name = tidy(value, INVISIBLE);
  const length = [...name].length;
  if (length < min || length > max) fail('name-invalid', `Ein Name hat ${min} bis ${max} Zeichen.`, `A name has ${min} to ${max} characters.`);
  if (!NAME_CHARS.test(name) || !/[\p{L}\p{N}]/u.test(name)) fail('name-invalid', 'Bitte nimm für den Namen Buchstaben, Ziffern und einfache Satzzeichen.', 'Please use letters, digits and simple punctuation for the name.');
  if (isBlocked(name)) fail('name-invalid', 'Dieser Name ist nicht erlaubt. Bitte wähle einen anderen.', 'This name is not allowed. Please choose another one.');
  return name;
}

/* --------------------------------------------------------------- Länder */

const COUNTRIES = new Set((
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ '
  + 'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR '
  + 'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP '
  + 'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ '
  + 'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW '
  + 'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ '
  + 'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split(' '));

export function country(value) {
  if (value == null || value === '') return null;
  const code = typeof value === 'string' ? value.toUpperCase() : '';
  if (!COUNTRIES.has(code)) fail('bad-request', 'Dieses Land kennt der Server nicht. Gebraucht wird ein Code wie „DE“.', 'Unknown country. Use a code such as "DE".');
  return code;
}

/** Avatar ist nur eine Kennung, nie eine Adresse. Unbekanntes wird zu null. */
export const avatar = (value) => (typeof value === 'string' && /^[A-Za-z0-9][\w./-]{0,59}$/.test(value) && !value.includes('..') && !value.includes('//') ? value : null);

export const profile = (msg) => ({ name: cleanName(msg.name), country: country(msg.country), avatar: avatar(msg.avatar) });
