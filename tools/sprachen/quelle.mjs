/*
 * Sammelt alle Texte der App auf Englisch ein, dazu das Deutsche als Verständnishilfe.
 *
 * Texte stehen im Quelltext als { de: '…', en: '…' } oder tr('…', '…'), oft mit eingesetzten Werten: `${n} points`.
 * Daraus wird ein Muster: „{0} points“. Entscheidungen im Text (n === 1 ? 'point' : 'points') werden ausgeschrieben,
 * damit jeder Eintrag ein ganzer Satz ist, den man übersetzen kann.
 *
 * collect() → Map Bereich → Map englisch → { de, werte: [Ausdrücke hinter {0}, {1} …] }
 * Bereiche: 'app' (Oberfläche, Kern, Kataloge, Kartensets und alles, was in mehreren Spielen vorkommt), 'spiel/<id>',
 * 'lektion/<id>' und 'regeln/<id>' (Zeile für Zeile, ohne Aufzählungszeichen)
 */
import { parse } from 'acorn';
import { full } from 'acorn-walk';
import { readFileSync, readdirSync } from 'node:fs';
import { LANGS, line } from '../../app/sprache.js';

const root = new URL('../../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
const PAIRS = new Set(['GROUPS']);   // Listen aus [deutsch, englisch], die am Wortschatz nicht zu erkennen sind
const EXTRA = { club: 'Kreuz', spade: 'Pik', heart: 'Herz', diamond: 'Karo', twos: 'Zweien', two: 'Zwei', 'not {0}': 'nicht {0}', '{0} no trump': '{0} Ohne Trumpf', '{0} no trumps': '{0} Ohne Trumpf', 'no trump': 'Ohne Trumpf', 'no trumps': 'Ohne Trumpf', 'Re points': 'Augen Re', 'Kontra points': 'Augen Kontra', 'no 90': 'keine 90', 'no 60': 'keine 60', 'no 30': 'keine 30', 'you and {0}': 'du und {0}', Maid: 'Peter', 'no. {0}': 'Nr. {0}', Garde: 'Garde', 'Garde sans': 'Garde sans', 'Garde contre': 'Garde contre', Petite: 'Petite', Pousse: 'Pousse', Spitz: 'Spitz', Hansl: 'Hansl', Rekontra: 'Rekontra', 'Wenz Tout': 'Wenz Tout', 'Capot {0}': 'Capot {0}', 'Générale {0}': 'Générale {0}', Peter: 'Peter (die übrige Karte beim Schwarzen Peter)' };   // entstehen erst im Programm, etwa durch Abschneiden der Mehrzahl
const MOST = 32;   // so viele Fassungen eines Satzes höchstens ausschreiben

const isLang = (n, lang) => n.type === 'BinaryExpression' && /^===?$/.test(n.operator) && [n.left, n.right].some((x) => x.type === 'Literal' && x.value === lang);
const wordy = (s) => /\p{L}{2}/u.test(s);

/** Alle Fassungen eines Ausdrucks als Listen von Teilen: Text oder { ph: Quelltext, node }. */
function variants(node, src, lang) {
  const hole = [[{ ph: src.slice(node.start, node.end), node }]];
  const product = (lists) => { let all = [[]]; for (const l of lists) { if (all.length * l.length > MOST) return null; all = all.flatMap((a) => l.map((b) => [...a, ...b])); } return all; };
  switch (node.type) {
    case 'Literal': return typeof node.value === 'string' || typeof node.value === 'number' ? [[String(node.value)]] : hole;
    case 'CallExpression': return node.callee.type === 'MemberExpression' && node.callee.property.name === 'trim' ? variants(node.callee.object, src, lang) : hole;
    case 'ParenthesizedExpression': return variants(node.expression, src, lang);
    case 'ConditionalExpression': {
      if (isLang(node.test, lang)) return variants(node.consequent, src, lang);
      if (isLang(node.test, 'de') || isLang(node.test, 'en')) return variants(node.alternate, src, lang);
      const both = [...variants(node.consequent, src, lang), ...variants(node.alternate, src, lang)];
      return both.length > MOST || both.every((v) => v.length === 1 && v[0].ph) ? hole : both;
    }
    case 'TemplateLiteral': {
      const lists = node.quasis.flatMap((q, i) => [[[q.value.cooked]], ...(node.expressions[i] ? [variants(node.expressions[i], src, lang)] : [])]);
      return product(lists) || product(node.quasis.flatMap((q, i) => [[[q.value.cooked]], ...(node.expressions[i] ? [[[{ ph: src.slice(node.expressions[i].start, node.expressions[i].end), node: node.expressions[i] }]]] : [])]));
    }
    case 'BinaryExpression': if ([node.left, node.right].some((x) => x.type === 'Literal' && typeof x.value === 'number')) return hole;   // gerechnet, nicht aneinandergehängt
      return node.operator === '+' ? product([variants(node.left, src, lang), variants(node.right, src, lang)]) || hole : hole;
    default: return hole;
  }
}

/** Teile → { text: 'Muster {0}', werte }. Spielernamen stehen im Text als {s0}, auch sie sind nur ein Platzhalter. */
function pattern(parts) {
  let text = ''; const werte = []; const nodes = [];
  for (const p of parts) if (typeof p === 'string') text += p.replace(/^\}/, () => (text.endsWith('{s\u0001') ? '' : '}')); else {
    if (text.endsWith('{s')) { text = `${text}\u0001`; werte.push('Spielername'); } else { text += `\u0002${werte.length}\u0003`; werte.push(p.ph); nodes.push(p.node); }
  }
  // {s␁…} zu einem Platzhalter zusammenziehen
  let i = -1; text = text.replace(/\{s\u0001|\u0002\d+\u0003/g, () => { i += 1; return `{${i}}`; });
  return { text, werte, nodes };
}
const clean = (s) => s.replace(/\u0001|\u0002|\u0003/g, '');

/** Texte einer Quelldatei. add(en, de, werte). vocabulary: { de, en } Wörter aus schon bekannten Paaren, für Listen ohne Kennzeichnung */
function fromSource(file, add, vocabulary = null) {
  const src = read(file); const ast = parse(src, { ecmaVersion: 'latest', sourceType: 'module' }); const seen = new Set();
  const lists = [];
  const words = (node, de) => {   // einzelne Wörter, die irgendwo im englischen Teil stehen: Listen, Tabellen, Rückgabewerte
    full(node, (n) => {
      if (seen.has(n)) return;
      if (n.type === 'TemplateLiteral' || (n.type === 'Literal' && typeof n.value === 'string')) { seen.add(n); if (!skip.has(n)) for (const v of variants(n, src, 'en')) put(v, de); }
    });
  };
  const skip = new Set(); // Zeichenketten, die kein Text sind: Schlüssel, Vergleiche, Suchmuster
  full(ast, (n) => {
    if (n.type === 'BinaryExpression' && /^[!=]==?$/.test(n.operator)) { skip.add(n.left); skip.add(n.right); }
    if (n.type === 'MemberExpression' && n.computed) skip.add(n.property);
    if (n.type === 'Property' && !n.computed) skip.add(n.key);
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && /^(includes|startsWith|endsWith|split|join|indexOf|replace|replaceAll|padStart|padEnd|test|match|has|get)$/.test(n.callee.property.name)) for (const a of n.arguments) skip.add(a);
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && /^(kit|sum|cards)/.test(n.callee.name)) for (const a of n.arguments) skip.add(a);
  });
  // Helfer wie T(de, en) oder add(punkte, de, en): Name → an welchen Stellen Deutsch und Englisch stehen
  const made = new Map(); full(ast, (n) => { if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) made.set(n.id.name, n.init); });
  const helpers = new Map([['tr', [[0, 1]]], ['fail', [[1, 2]]]]);
  full(ast, (n) => {
    const fn = n.type === 'VariableDeclarator' && /Function/.test(n.init?.type || '') ? n.init : n.type === 'FunctionDeclaration' ? n : null; if (!fn || !n.id?.name) return; const names = fn.params.map((x) => x.name || x.left?.name || '');
    const at = names.flatMap((x, i) => { const m = /^(.*?)(de|De)$/.exec(x); const k = m ? names.indexOf(`${m[1]}${m[2] === 'de' ? 'en' : 'En'}`) : -1; return k < 0 ? [] : [[i, k]]; }); 
    // both = (a, b) => ({ de: a, en: b })
    if (!at.length) full(fn.body, (o) => { if (o.type !== 'ObjectExpression') return; const p = {}; for (const x of o.properties) if (x.key) p[x.key.name ?? x.key.value] = x.value; const i = names.indexOf(p.de?.name); const k = names.indexOf(p.en?.name); if (i >= 0 && k >= 0) at.push([i, k]); });
    if (at.length) helpers.set(n.id.name, [...(helpers.get(n.id.name) || []), ...at]);
  });
  const put = (parts, de) => { const { text, werte, nodes } = pattern(parts); const t = clean(text); if (wordy(t.replace(/\{\d+\}/g, '')) || /^[Aa] \{0\}$/.test(t)) add(t, de, werte); for (const x of nodes) words(x, de); };
  const pair = (en, de) => {
    // { de: ['eins', 'zwei'], en: ['one', 'two'] } und { de: { C: 'Kreuz' }, en: { C: 'clubs' } }
    if (en.type === 'ArrayExpression') { en.elements.forEach((x, i) => { if (x) pair(x, de?.type === 'ArrayExpression' ? de.elements[i] : null); }); return; }
    if (en.type === 'ObjectExpression') { const at = (o, key) => o?.type === 'ObjectExpression' && o.properties.find((x) => x.key && (x.key.name ?? x.key.value) === key)?.value; for (const x of en.properties) if (x.key) pair(x.value, at(de, x.key.name ?? x.key.value) || null); return; }
    const all = variants(en, src, 'en'); const german = de ? variants(de, src, 'de') : [];
    const raw = de ? src.slice(de.start, de.end) : ' ';
    all.forEach((v, i) => put(v, german.length === all.length ? clean(pattern(german[i]).text) : raw));
    seen.add(en);
  };
  full(ast, (n) => {
    if (n.type === 'ObjectExpression') {
      const p = {}; for (const x of n.properties) if (x.key) p[x.key.name ?? x.key.value] = x.value;
      if (p.de && p.en) pair(p.en, p.de);
    }
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier') for (const [i, k] of helpers.get(n.callee.name) || []) if (n.arguments[k]) pair(n.arguments[k], n.arguments[i]);
    // const en = …, const whoEn = …
    if (n.type === 'VariableDeclarator' && n.init && n.id.type === 'Identifier' && /^en$|En$|EN$|_en$/.test(n.id.name)) pair(n.init, null);
    if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && /^en$|En$/.test(n.left.name)) pair(n.right, null);
    // en.push('noch ein Teil')
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.type === 'Identifier' && /^en$|En$/.test(n.callee.object.name) && /^(push|unshift)$/.test(n.callee.property.name)) for (const a of n.arguments) pair(a, null);
    // text.en += '. Und noch ein Satz'
    if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && !n.left.computed && n.left.property.name === 'en') pair(n.right, null);
    // [0.36, 'knapp jede dritte Karte', 'nearly one card in three']: erst deutsch, dann englisch, am Wortschatz zu erkennen
    if (n.type === 'ArrayExpression' && vocabulary) lists.push(n);
    // [['hand', 'Hand', 'hand'], …].map(([id, de, en]) => …)
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression') for (const f of n.arguments) if (/Function/.test(f.type) && f.params[0]?.type === 'ArrayPattern') {
      const names = f.params[0].elements.map((x) => x?.name); const i = names.indexOf('de'); const k = names.indexOf('en'); if (i < 0 || k < 0) continue; let from = n.callee.object; while (from.type === 'CallExpression') from = from.callee.object || from.arguments[0]; if (from.type === 'Identifier') from = made.get(from.name);
      if (from?.type === 'ArrayExpression') for (const x of from.elements) if (x?.type === 'ArrayExpression' && x.elements[k]) pair(x.elements[k], x.elements[i]);
    }
    // const GROUPS = [['Kellergeister', 'cellar ghosts'], …]
    if (n.type === 'VariableDeclarator' && n.init?.type === 'ArrayExpression' && PAIRS.has(n.id.name)) for (const x of n.init.elements) if (x.type === 'ArrayExpression' && x.elements.length > 1) pair(x.elements[1], x.elements[0]);
    // lang === 'de' ? 'und' : 'and'
    if (n.type === 'ConditionalExpression' && isLang(n.test, 'de')) pair(n.alternate, n.consequent);
  });
  for (const list of lists) {
    const text = list.elements.filter((x) => x && ((x.type === 'Literal' && typeof x.value === 'string') || x.type === 'TemplateLiteral') && !skip.has(x) && variants(x, src, 'en').some((v) => /\p{L}/u.test(v.filter((y) => typeof y === 'string').join('')))); if (text.length < 2 || text.some((x) => seen.has(x))) continue;
    const tongue = text.map((x) => { let score = 0; for (const w of variants(x, src, 'en')[0].filter((y) => typeof y === 'string').join(' ').toLowerCase().split(/[^\p{L}]+/u)) if (w.length > 1) score += (vocabulary.en.has(w) ? 1 : 0) - (vocabulary.de.has(w) ? 1 : 0); return Math.sign(score); });
    const first = tongue.indexOf(1); if (first < 1 || tongue.slice(first).includes(-1) || !tongue.slice(0, first).includes(-1)) continue;
    const cut = tongue.lastIndexOf(-1) + 1; text.slice(cut).forEach((x, i) => { if (tongue[cut + i] === 1 || cut + i >= first) pair(x, text[i]); });
  }
  // Was sonst noch nach einem englischen Satz aussieht
  if (vocabulary) full(ast, (n) => {
    if (seen.has(n) || skip.has(n) || !(n.type === 'TemplateLiteral' || (n.type === 'Literal' && typeof n.value === 'string'))) return;
    for (const v of variants(n, src, 'en')) { const own = v.filter((x) => typeof x === 'string').join(' ').toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 1); const en = own.filter((w) => vocabulary.en.has(w)).length; const de = own.filter((w) => vocabulary.de.has(w)).length; if (own.length && en === own.length && de < en && (own.length > 1 || /\s/.test(v.filter((x) => typeof x === 'string').join('')))) put(v, ' '); }
  });
}

/** Texte einer JSON-Datei: überall, wo de und en nebeneinander stehen. */
function fromJson(data, add) {
  if (Array.isArray(data)) { for (const x of data) fromJson(x, add); return; }
  if (!data || typeof data !== 'object') return;
  if (typeof data.en === 'string' && Object.keys(data).some((k) => k !== 'de' && k !== 'en' && LANGS[k])) return;   // schon von Hand übersetzt, wie der Name „Hearts“, der auch eine Farbe ist
  if (typeof data.en === 'string' && data.de !== undefined && wordy(data.en) && !/\.(md|json)$/.test(data.en)) add(data.en, data.de, []);
  for (const x of Object.values(data)) fromJson(x, add);
}



export const games = () => readdirSync(new URL('packs/games/', root)).filter((g) => !g.startsWith('.')).sort();
export const HOUSE = 'catalog/hausregeln.json';   // Nachschlagewerk für docs/HAUSREGELN.md, die App zeigt es nicht

export function collect() {
  const all = new Map(); const vocabulary = { de: new Set(), en: new Set() };
  // Ohne deutsches Gegenstück zählt nur, was wirklich nach Englisch aussieht. Sonst rutschen Kennungen aus dem Programm hinein.
  const english = (en) => { const w = en.replace(/\{\d+\}/g, '').toLowerCase().split(/[^\p{L}]+/u).filter((x) => x.length > 1); return w.length > 0 && w.filter((x) => vocabulary.en.has(x)).length * 2 >= w.length && (/[\s-]/.test(en) || !vocabulary.de.has(w[0])); };
  const into = (area) => { if (!all.has(area)) all.set(area, new Map()); const map = all.get(area); return (en, de, werte = []) => { if (en === 'en' || en === 'de') return; const german = typeof de === 'string' ? de.trim() : ''; if (!german && !english(en)) return; if (!map.has(en)) map.set(en, { de: german, werte }); }; };
  const app = into('app');
  // Wortschatz beider Sprachen aus allem, was gekennzeichnet ist
  const learn = (en, de) => { if (!de || typeof de !== 'string') return; for (const [set, text] of [[vocabulary.de, de], [vocabulary.en, en]]) for (const w of text.toLowerCase().split(/[^\p{L}]+/u)) if (w.length > 1) set.add(w); };
  for (const id of games()) { fromJson(JSON.parse(read(`packs/games/${id}/paket.json`)), learn); fromJson(JSON.parse(read(`packs/games/${id}/lektionen.json`)), learn); }
  for (const f of readdirSync(new URL('app/', root), { recursive: true }).sort()) if (f.endsWith('.js')) fromSource(`app/${f}`, app);
  for (const f of ['core/runtime.js', ...readdirSync(new URL('server/', root)).filter((x) => x.endsWith('.js')).map((x) => `server/${x}`)]) fromSource(f, app);
  for (const f of readdirSync(new URL('catalog/', root)).filter((x) => x.endsWith('.json') && `catalog/${x}` !== HOUSE)) fromJson(JSON.parse(read(`catalog/${f}`)), app);
  for (const kind of ['cards', 'coins', 'ai']) for (const id of readdirSync(new URL(`packs/${kind}/`, root))) { fromJson(JSON.parse(read(`packs/${kind}/${id}/paket.json`)), app); }
  for (const id of games()) {
    const add = into(`spiel/${id}`); fromJson(JSON.parse(read(`packs/games/${id}/paket.json`)), add); fromSource(`packs/games/${id}/game.js`, add, vocabulary);
    fromJson(JSON.parse(read(`packs/games/${id}/lektionen.json`)), into(`lektion/${id}`));
    const [en, de] = ['en', 'de'].map((l) => read(`packs/games/${id}/regeln.${l}.md`).split('\n').map((x) => line(x)[1]).filter(Boolean)); const rule = into(`regeln/${id}`); en.forEach((x, i) => rule(x, en.length === de.length ? de[i] : ''));
  }
  for (const [en, de] of Object.entries(EXTRA)) app(en, de);
  // Was in mehreren Bereichen gleich lautet, wird nur einmal übersetzt.
  // Steht dafür im Deutschen aber Verschiedenes, bleibt es getrennt: „Speed“ ist ein Spiel und beim Quartett ein Wert. Lange Sätze meinen immer dasselbe.
  const count = new Map(); for (const m of all.values()) for (const en of m.keys()) count.set(en, (count.get(en) || 0) + 1); const shared = all.get('app');
  for (const [area, m] of all) if (area !== 'app') for (const [en, x] of m) if (count.get(en) > 1) {
    const there = shared.get(en); if (en.length <= 24 && /\p{L}/u.test(there?.de.replace(/\{\d+\}/g, '') || '') && /\p{L}/u.test(x.de.replace(/\{\d+\}/g, '')) && there.de.toLowerCase() !== x.de.toLowerCase()) continue; m.delete(en); if (!there) shared.set(en, x); else if (!there.de) there.de = x.de;
  }
  return all;
}
