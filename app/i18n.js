/*
 * Zweisprachige Texte: tr('Neue Partie', 'New game').
 * Weitere Sprachen: extra.fr = { 'New game': 'Nouvelle partie' }, Schlüssel ist der englische Text.
 */
import { settings } from './store.js';
import { t } from '../core/runtime.js';

export const extra = {};
export const tr = (de, en) => (settings.lang === 'de' ? de : extra[settings.lang]?.[en] ?? en);
export const tx = (text) => t(text, settings.lang);

const COUNTRIES = 'AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW'.split(' ');
export function countries() {
  let names;
  try { names = new Intl.DisplayNames([settings.lang], { type: 'region' }); } catch { names = { of: (c) => c }; }
  return COUNTRIES.map((code) => ({ code, name: names.of(code) || code })).sort((a, b) => a.name.localeCompare(b.name, settings.lang));
}
export function countryName(code) {
  if (!code) return tr('Ohne Land', 'No country');
  try { return new Intl.DisplayNames([settings.lang], { type: 'region' }).of(code); } catch { return code; }
}
export const num = (n) => new Intl.NumberFormat(settings.lang).format(n).replace(/^-/, '−');
export const signed = (n) => (n > 0 ? `+${num(n)}` : n < 0 ? `−${num(-n)}` : '0');
