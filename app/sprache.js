/*
 * Übersetzungen zur Laufzeit.
 *
 * Alle Texte stehen im Quelltext auf Deutsch und Englisch. Für jede weitere Sprache gibt es ein Wörterbuch
 * „englischer Satz → Übersetzung“ (sprachen/<code>/). Viele Sätze enthalten Werte. Im Wörterbuch steht dann ein
 * Muster: „{0} points“. Kommt „12 points“ aus einem Spiel, passt das Muster, und {0} wird eingesetzt. Was in {0}
 * steht, wird selbst wieder übersetzt, etwa „king of hearts“.
 *
 * Artikel: {el:0} setzt den passenden Artikel vor den Wert, {~o:0} nur die passende Endung. Welche Wörter weiblich
 * oder Mehrzahl sind, steht unten bei der Sprache und in ihrem Wörterbuch unter "geschlecht".
 *
 * Diese Datei kennt weder Oberfläche noch Speicher, die Werkzeuge in tools/ benutzen sie genauso.
 */

/**
 * Eingebaute Sprachen. locale: für Datum und Zahlen. forms: Artikel für männlich, weiblich, Mehrzahl männlich, weiblich.
 * mend: Nachbesserungen am fertigen Satz. cards: Farben und Bilder in Mehrzahl und Einzahl mit Geschlecht. decks: wie sie auf anderen Kartenbildern heißen,
 * Schlüssel ist der englische Name aus dem Kartenset („Acorns“). Was hier fehlt, heißt dort genauso.
 */
export const LANGS = {
  de: { name: 'Deutsch', locale: 'de-DE' },
  en: { name: 'English', locale: 'en-GB' },
  es: { name: 'Español', locale: 'es-ES', mend: [[/(?<![\d.,])1 (carta|punto|moneda|baza|ronda|pareja|partida|victoria)s( restante)?s?(?!\p{L})/gu, '1 $1$2'], [/(\d)\.(\d+)(?= ?[s%])/g, '$1,$2'], [/(?<=^|[.!?:] )([^.!?:¡¿]*)¡([^.!?¡¿]*!)/g, '¡$1$2'], [/(?<=^|[.!?:] )(?!¡)((?:(?!\{s\d\}: )[^.!?:¡¿])+!)/g, '¡$1'], [/(?<=^|[.!?:] )(?!¿)((?:(?!\{s\d\}: )[^.!?:¡¿])+\?)/g, '¿$1']],
    has: { drop: /^(el|la|los|las) /i, keep: /^(un|una|unos|unas|más|ningún|ninguna) /i }, bare: { del: 'de ', al: 'a ' },
    forms: { el: ['el ', 'la ', 'los ', 'las '], del: ['del ', 'de la ', 'de los ', 'de las '], al: ['al ', 'a la ', 'a los ', 'a las '], un: ['un ', 'una ', 'unos ', 'unas '], este: ['este ', 'esta ', 'estos ', 'estas '], otro: ['otro ', 'otra ', 'otros ', 'otras '], todo: ['todo el ', 'toda la ', 'todos los ', 'todas las '] }, end: ['o', 'a', 'os', 'as'],
    cards: { C: ['tréboles', 'trébol', 'm'], S: ['picas', 'pica', 'f'], H: ['corazones', 'corazón', 'm'], D: ['diamantes', 'diamante', 'm'], J: ['jotas', 'jota', 'f'], Q: ['reinas', 'reina', 'f'] },
    decks: { Acorns: ['bellotas', 'bellota', 'f'], Leaves: ['hojas', 'hoja', 'f'], Bells: ['cascabeles', 'cascabel', 'm'], Shields: ['escudos', 'escudo', 'm'], Roses: ['rosas', 'rosa', 'f'], Batons: ['bastos', 'basto', 'm'], Swords: ['espadas', 'espada', 'f'], Cups: ['copas', 'copa', 'f'], Coins: ['oros', 'oro', 'm'], Jack: ['sotas', 'sota', 'f'], Knight: ['caballos', 'caballo', 'm'], Ober: ['Ober', 'Ober', 'm'], Unter: ['Unter', 'Unter', 'm'], Under: ['Under', 'Under', 'm'] },
    gender: { f: 'dama carta baza figura pareja escalera secuencia mano mesa partida ronda puja apuesta base columna celda ficha moneda regla escoba primiera pila fila subida última primera', mp: 'triunfos puntos comodines ases reyes doses treses cuatros cincos seises sietes ochos nueves dieces', fp: 'cartas bazas figuras parejas fichas monedas' } },
  fr: { name: 'Français', locale: 'fr-FR', mend: [[/(\d+) ou plus (points?)/g, '$1 $2 ou plus'], [/(\d+) de (\d+)/g, '$1 sur $2'], [/(?<![\d.,])1 (carte|point|pièce|manche|partie|victoire)s( restante)?s?(?!\p{L})/gu, '1 $1$2'], [/(\d)\.(\d+)(?= ?[s%])/g, '$1,$2'], [/(?<=[\p{L}\d»}])([!?]|:(?= ))/gu, '\u00a0$1'], [/((?:[2-9]|\d\d+|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize) )(cœur|pique|trèfle)(?!\p{L})/giu, '$1$2s'], [/((?:[2-9]|\d\d+|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize) )(carreau)(?!\p{L})/giu, '$1$2x']], has: { drop: /^(?:(?:le|la|les) |l’)/i, keep: /^(un|une|des|plus|aucun|aucune) /i }, bare: { du: 'de ', au: 'à ', de: 'de ' },
    forms: { le: ['le ', 'la ', 'les ', 'les ', 'l’'], du: ['du ', 'de la ', 'des ', 'des ', 'de l’'], au: ['au ', 'à la ', 'aux ', 'aux ', 'à l’'], un: ['un ', 'une ', 'des ', 'des '], ce: ['ce ', 'cette ', 'ces ', 'ces ', { m: 'cet ' }], de: ['de ', 'de ', 'de ', 'de ', 'd’'], tout: ['tout le ', 'toute la ', 'tous les ', 'toutes les '] }, end: ['', 'e', 's', 'es'],
    cards: { C: ['trèfles', 'trèfle', 'm'], S: ['piques', 'pique', 'm'], H: ['cœurs', 'cœur', 'm'], D: ['carreaux', 'carreau', 'm'], J: ['valets', 'valet', 'm'], Q: ['dames', 'dame', 'f'] },
    decks: { Acorns: ['glands', 'gland', 'm'], Leaves: ['feuilles', 'feuille', 'f'], Bells: ['grelots', 'grelot', 'm'], Shields: ['écus', 'écu', 'm'], Roses: ['roses', 'rose', 'f'], Batons: ['bâtons', 'bâton', 'm'], Swords: ['épées', 'épée', 'f'], Cups: ['coupes', 'coupe', 'f'], Coins: ['deniers', 'denier', 'm'], Knight: ['cavaliers', 'cavalier', 'm'], Ober: ['Ober', 'Ober', 'm'], Unter: ['Unter', 'Unter', 'm'], Under: ['Under', 'Under', 'm'] }, vowel: /^[aeiouyàâéèêëîïôœùûh]/i,
    gender: { f: 'carte main partie manche enchère mise base colonne cellule pile paire suite séquence égalité hausse rangée figure couleur table règle annonce défausse pioche tierce quinte quarte river dernière première basse', mp: 'rois atouts points jokers plis jetons neufs', fp: 'cartes figures paires' } },
  pt: { name: 'Português (Brasil)', locale: 'pt-BR', two: ['dois', 'duas'], mend: [[/(?<![\d.,])1 (carta|ponto|moeda|vaza|rodada|partida|vitória)s( restante| liberada)?s?(?!\p{L})/gu, '1 $1$2'], [/(\d)\.(\d+)(?= ?[s%])/g, '$1,$2']],
    has: { drop: /^(o|a|os|as) /i, keep: /^(um|uma|uns|umas|mais|nenhum|nenhuma) /i }, bare: { do: 'de ', no: 'em ', ao: 'a ', pelo: 'por ' },
    forms: { o: ['o ', 'a ', 'os ', 'as '], do: ['do ', 'da ', 'dos ', 'das '], no: ['no ', 'na ', 'nos ', 'nas '], ao: ['ao ', 'à ', 'aos ', 'às '], pelo: ['pelo ', 'pela ', 'pelos ', 'pelas '], um: ['um ', 'uma ', 'uns ', 'umas '], este: ['este ', 'esta ', 'estes ', 'estas '], outro: ['outro ', 'outra ', 'outros ', 'outras '], todo: ['todo o ', 'toda a ', 'todos os ', 'todas as '] }, end: ['o', 'a', 'os', 'as'],
    cards: { C: ['paus', 'paus', 'mp'], S: ['espadas', 'espadas', 'fp'], H: ['copas', 'copas', 'fp'], D: ['ouros', 'ouros', 'mp'], J: ['valetes', 'valete', 'm'], Q: ['damas', 'dama', 'f'] },
    decks: { Acorns: ['bolotas', 'bolotas', 'fp'], Leaves: ['folhas', 'folhas', 'fp'], Bells: ['guizos', 'guizos', 'mp'], Shields: ['escudos', 'escudos', 'mp'], Roses: ['rosas', 'rosas', 'fp'], Knight: ['cavaleiros', 'cavaleiro', 'm'], Ober: ['Ober', 'Ober', 'm'], Unter: ['Unter', 'Unter', 'm'], Under: ['Under', 'Under', 'm'] },
    gender: { f: 'carta vaza figura sequência trinca quadra mão mesa partida rodada aposta base coluna célula ficha moeda regra pilha fileira saída última primeira', mp: 'trunfos pontos curingas ases reis treses quatros cincos setes oitos noves dezes', fp: 'cartas vazas figuras fichas moedas' } },
};
/** Diese beiden stehen im Quelltext selbst, alle anderen kommen aus Wörterbüchern. */
export const isSource = (lang) => lang === 'de' || lang === 'en';

const PLAIN = { C: ['clubs', 'club'], S: ['spades', 'spade'], H: ['hearts', 'heart'], D: ['diamonds', 'diamond'], J: ['jacks', 'jack'], Q: ['queens', 'queen'] };
const KNOWN = new Set(['Clubs', 'Spades', 'Hearts', 'Diamonds', 'Jack', 'Queen', 'Batons', 'Swords', 'Cups', 'Coins']);   // wo eine Sprache dafür kein eigenes Wort nennt, bleibt es beim gewohnten
const BEFORE = Object.fromEntries(Object.entries({ count: 'no one two three four five six seven eight nine ten eleven twelve', raise: 'kontra re subkontra rekontra mordkontra', suit: 'clubs spades hearts diamonds' }).flatMap(([k, w]) => w.split(' ').map((x) => [x, k])));
const HOLE = /\{(\d+)\}/g;
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const shape = (en) => new RegExp(`^${en.split(HOLE).map((x, i, all) => (i % 2 ? (all[i + 1] === '' && i + 2 < all.length ? '([^\\s,.;:]*)' : '([\\s\\S]*?)') : esc(x))).join('')}$`, 'u');
/** Zähler wie „{0} cards“: Davor steht eine Zahl, nicht „Last“ oder „tens with a“. */
const COUNTED = /^\{0\} (?:cards?|points?|coins?|rounds?|games?|wins?|trumps?|tricks?|pairs?|players?|decks?|texts?|cells?|days?|hearts?|kings?|bouts?)$/;
const NUMERIC = /^(?:[\d.,+−-]+|no|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/i;
const CARDNAME = /^(?:King|Queen|Jack|Ace|Knight|Joker|Clubs|Spades|Hearts|Diamonds|Ten|Nine|Eight|Seven|Six|Five|Four|Three|Two)\b/;
const KNOWS = 1e4;   // Muster, bei denen auch alle Werte bekannt sind, gehen immer vor
const weightOf = (en) => en.replace(HOLE, '').replace(/[^\p{L}\d]/gu, '').length;
const FILL = /\{(~?)(?:(\p{L}*):)?(\d+)\}/gu;
/** Zeile einer Regeldatei → [Zeichen davor, Text] */
export const line = (x) => { const m = /^(\s*(?:#{1,4}\s+|-\s+|\d+\.\s+)?)(.*)$/.exec(x.trimEnd()); return [m[1], m[2]]; };

/** Platzhalter müssen in der Übersetzung alle vorkommen, und nur sie. Gibt null zurück oder sagt, was nicht stimmt. */
export function problem(en, text, lang) {
  const want = new Set([...en.matchAll(HOLE)].map((m) => m[1])); const have = new Set(); let odd = null; const { forms = {} } = LANGS[lang] || {};
  const rest = text.replace(FILL, (all, end, form, n) => { if (!end) have.add(n); if (form && !end && !forms[form.toLowerCase()]) odd = all; if (!want.has(n)) odd = all; return ''; });
  if (odd) return { kind: 'odd', what: odd }; for (const n of want) if (!have.has(n)) return { kind: 'missing', what: `{${n}}` };
  const seats = (s) => [...new Set(s.match(/\{s\d\}/g) || [])].sort().join(); if (seats(en) !== seats(text)) return { kind: 'missing', what: seats(en) || seats(text) };
  const braces = (s) => (s.replace(/\{s?\d+\}/g, '').match(/[{}]/g) || []).length; if (braces(rest) !== braces(en)) return { kind: 'odd', what: '{ }' };
  if ((en.match(/\*\*/g) || []).length % 2 !== (text.match(/\*\*/g) || []).length % 2) return { kind: 'odd', what: '**' };
  return null;
}

export class Translator {
  constructor(lang, { gender = {} } = {}) {
    this.lang = lang; this.info = LANGS[lang] || { locale: lang }; this.areas = new Map(); this.current = null; this.cache = new Map(); this.memo = new Map(); this.kinds = new Map();
    ['m', 'f', 'mp', 'fp'].forEach((k, i) => { for (const w of [...(this.info.gender?.[k] || '').split(' '), ...(gender[k] || '').split(' ')]) if (w) this.kinds.set(w, i); });
    for (const [many, one, g] of [...Object.values(this.info.decks || {}), ...Object.values(this.info.cards || {})]) { const i = 'mf'.indexOf(g[0]); this.kinds.set(many.toLowerCase(), i + 2); if (g.length < 2) this.kinds.set(one.toLowerCase(), i); }
  }

  /** area: 'app' oder die ID eines Spiels. Spätere Einträge gehen vor, so überschreiben eigene Übersetzungen die mitgelieferten. */
  add(area, dict) {
    if (!this.areas.has(area)) this.areas.set(area, { words: new Map(), patterns: new Map(), ends: new Map() }); const a = this.areas.get(area);
    for (const [en, text] of Object.entries(dict || {})) {
      if (!text) continue; a.words.set(en, text);
      if (/\{\d+\}/.test(en)) a.patterns.set(en, { en, text, chunk: en.split(HOLE).filter((_, i) => i % 2 === 0).reduce((x, y) => (y.length > x.length ? y : x), ''), weight: weightOf(en), re: null });
      // Anhängsel wie „, game {0}“ oder Anfänge wie „Your turn: “ setzt das Spiel selbst mit anderem zusammen
      const tail = /^(\s|[.,;:!?] )/.test(en); if ((tail || /\s$/.test(en)) && /\p{L}/u.test(en)) a.ends.set(en, { en, text, tail, chunk: en.split(HOLE).filter((_, i) => i % 2 === 0).reduce((x, y) => (y.length > x.length ? y : x), ''), weight: weightOf(en), re: null });
    }
    this.#forget();
  }
  #forget() { this.cache.clear(); this.memo.clear(); }
  remove(area, en) { const a = this.areas.get(area); a?.words.delete(en); a?.patterns.delete(en); a?.ends.delete(en); this.#forget(); }
  /** Das Spiel, das gerade offen ist: Seine Wörter gehen bei Mehrdeutigem vor. */
  open(area) { if (this.current !== area) { this.current = area; this.#forget(); } }

  /** 7.5 → 7,5 und 1,000 → 1.000, wie die Sprache Zahlen schreibt */
  #digits(en) { return /^[+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(en) && /[.,]/.test(en) ? en.replace(/[.,]/g, (c) => (this.marks ||= (() => { const p = new Intl.NumberFormat(this.info.locale, { useGrouping: 'always' }).formatToParts(12345.6); return { ',': p.find((x) => x.type === 'group')?.value ?? '', '.': p.find((x) => x.type === 'decimal')?.value ?? '.' }; })())[c]) : en; }

  #order() { const first = [this.current, 'app'].filter((k) => this.areas.has(k)); return [...first, ...[...this.areas.keys()].filter((k) => !first.includes(k))].map((k) => this.areas.get(k)); }

  say(en) {
    if (typeof en !== 'string' || !en) return en;
    let out = this.cache.get(en); if (out === undefined) { if (this.cache.size > 6000) this.cache.clear(); out = this.loose(en) ?? en; for (const [bad, good] of out === en ? [] : this.info.mend || []) out = out.replace(bad, good); this.cache.set(en, out); } return out;
  }

  /** So viel wie möglich übersetzt: Werte wie die Namen von Mitspielern bleiben stehen, von mehreren Sätzen notfalls einer. */
  loose(en) {
    const t = this.find(en); if (t !== null) return t; const name = /^(\p{Lu}\p{L}+): (.+)$/su.exec(en); if (name) { const rest = this.find(name[2]); if (rest !== null) return `${name[1]}: ${rest}`; }
    const p = this.#pattern(en, 0, this.#order(), false); if (p) return p.text;
    const parts = en.split(/(?<=[.!?]) +/); if (parts.length < 2) return null; const done = parts.map((x) => this.loose(x)); return done.some((x) => x !== null) ? done.map((x, i) => x ?? parts[i]).join(' ') : null;
  }
  /** Wie say, aber null, wenn nicht alles bekannt ist. depth bremst Muster, die sich gegenseitig aufrufen. */
  find(en, depth = 0) {
    const old = this.memo.get(en); if (old && (old.text !== null || old.depth <= depth)) return old.text; if (this.memo.size > 20000) this.memo.clear();
    const text = this.#find(en, depth); this.memo.set(en, { text, depth }); return text;
  }
  #find(en, depth) {
    const order = this.#order(); if (/^(\{s\d\}|[A-Z]\d?(?!\p{L})|[^\p{L}])*$/u.test(en)) return this.#letters(en, order.slice(0, 1)) ?? this.#digits(en);   // Zahlen, Spielernamen, Kartenzeichen wie Q
    for (const a of order) if (a.words.has(en)) return a.words.get(en);
    if (depth > 9) return null;
    // „The king“ steht vielleicht nur als „the king“ da, oder umgekehrt
    const [c] = en; const other = c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase();
    if (other !== c) { const twin = other + en.slice(c.length); for (const a of order) if (a.words.has(twin)) { const t = a.words.get(twin); return (other === other.toUpperCase() ? t[0].toLowerCase() : t[0].toUpperCase()) + t.slice(1); } }
    const lead = /^\s+|\s+$/.exec(en); if (lead) { const t = this.find(en.trim(), depth + 1); if (t != null) return en.replace(en.trim(), () => t); }
    const near = order.slice(0, 2);
    return this.#pattern(en, depth, near, true)?.text ?? this.#ends(en, depth, order) ?? (/[.!?] +\S/.test(en) ? null : this.#stop(en, depth)) ?? this.#list(en, depth) ?? this.#pieces(en, depth) ?? this.#bare(en, depth) ?? this.#pair(en, depth) ?? this.#turn(en, order) ?? this.#number(en)
      ?? (depth < 3 && /\w$/.test(en) ? this.#pattern(`${en} `, depth, near, true)?.text.trimEnd() : null)   // „You take {0} {1}“, wenn hinten nichts mehr kommt
      ?? this.#pattern(en, depth, order.slice(2), true)?.text ?? this.#small(en, depth);   // Muster anderer Spiele passen oft nur zufällig, darum zuletzt
  }

  /** Taugt v als Wert? Nicht über ein Satzende, nicht mit offenem Ende, kein Artikel allein. */
  #fits(v, en, pos, weight) { return !((v.startsWith('more ') && en.slice(0, pos).endsWith('or ')) || /[.!?] +\S|[:;,]$|^(the|an?)$/i.test(v) || (/: +\S/.test(v) && (pos || weight < 10)) || (/^[^ ]+( [^ ]+){0,3}[!?]$/.test(v) && v.length < en.length) || (/[.!?]$/.test(v) && en.endsWith(v) && v.length < en.length)); }

  /** Passt das Muster so, dass jeder Wert bekannt ist? Probiert alle Stellen, an denen ein Wert enden kann. Über ein Satzende reicht keiner. */
  #fit({ en: pattern, weight }, en, depth, starts, own) {
    const counted = COUNTED.test(pattern);
    const parts = pattern.split(HOLE); if (!en.startsWith(parts[0])) return null; const last = parts.length - 1; const values = {}; let tries = 0;
    const from = (i, pos) => {   // parts[i] ist die Nummer eines Platzhalters, parts[i + 1] der Text danach
      const after = parts[i + 1]; const ends = [];
      if (i + 1 === last) { if (en.endsWith(after) && en.length - after.length >= pos) ends.push(en.length - after.length); }
      else if (after) for (let at = en.indexOf(after, pos); at >= 0; at = en.indexOf(after, at + 1)) ends.push(at);
      else for (let at = pos; at <= en.length; at++) if (at === pos || at === en.length || /[\s,.;:!?]/.test(en[at])) ends.push(at);
      for (const end of ends) {
        if (++tries > 80) return false; const v = en.slice(pos, end); if (!this.#fits(v, en, pos, weight) || (counted && !(own ? !/(^| )(no|a|last)$/i.test(v) : NUMERIC.test(v)))) continue; let t = v ? this.find(v, depth + 1) : ''; if (t == null) continue;
        if (!pos && !starts && /^\p{Lu}\p{Ll}/u.test(v)) t = this.find(v[0].toLowerCase() + v.slice(1), depth + 1) ?? t;   // stand am Satzanfang und rückt nach innen
        if (pos && this.info.cards && CARDNAME.test(v) && !/^(Ober|Unter|Under)/.test(t)) t = t[0].toLowerCase() + t.slice(1);   // „Queen of Clubs“ mitten im Satz
        const old = values[parts[i]]; values[parts[i]] = t; if (i + 1 === last || from(i + 2, end + after.length)) return true; values[parts[i]] = old;
      }
      return false;
    };
    return from(1, parts[0].length) ? values : null;
  }
  /** Das Muster mit dem meisten festen Text. Bei strict müssen alle Werte bekannt sein. */
  #pattern(en, depth, areas, strict) {
    let best = null;
    for (const a of areas) for (const p of a.patterns.values()) {
      if (p.weight + KNOWS + 2 <= (best?.weight ?? 0)) continue; if (p.chunk && !en.includes(p.chunk)) continue;
      const own = a === this.areas.get(this.current); const whole = p.weight + KNOWS + (own ? 2 : 0); let values = whole > (best?.weight ?? 0) ? this.#fit(p, en, depth, /^\{(?:\p{L}+:)?0\}/u.test(p.text), own) : null; if (values) { if (p.en === '{0} of {1}' && this.info.cards && BEFORE[en.split(' of ').at(-1).toLowerCase()] === 'suit') values[1] = values[1].toLowerCase(); const out = this.fill(p.text, values); best = { weight: whole, text: /^\p{Lu}/u.test(en) && /^\p{Ll}/u.test(out) ? out[0].toUpperCase() + out.slice(1) : out }; continue; }
      if (strict || p.weight < 3 || p.weight <= (best?.weight ?? 0)) continue; const m = (p.re ||= shape(p.en)).exec(en); if (!m) continue;
      values = {}; [...p.en.matchAll(HOLE)].forEach((x, i) => { values[x[1]] ??= (m[i + 1] ? this.find(m[i + 1], depth + 1) : '') ?? m[i + 1]; }); best = { weight: p.weight, text: this.fill(p.text, values) };
    }
    return best;
  }

  /** Anhängsel und Anfänge. Der Rest muss bekannt sein, sonst sind es zufällig dieselben Wörter. */
  #ends(en, depth, areas) {
    let best = null;
    for (const a of areas) for (const p of a.ends.values()) {
      if ((best && p.weight <= best.weight) || p.en.length >= en.length || !en.includes(p.chunk)) continue;
      const inner = p.en.split(HOLE).map((x, i) => (i % 2 ? '([\\s\\S]*?)' : esc(x))).join(''); p.re ||= new RegExp(p.tail ? `^([\\s\\S]+?)${inner}$` : `^${inner}([\\s\\S]+)$`, 'u');
      const m = p.re.exec(en); if (!m) continue; const rest = this.find(p.tail ? m[1] : m.at(-1), depth + 1); if (rest == null) continue;
      const values = {}; let known = true; [...p.en.matchAll(HOLE)].forEach((x, i) => { const v = m[i + (p.tail ? 2 : 1)]; const t = v ? this.find(v, depth + 1) : ''; if (t == null) known = false; values[x[1]] ??= t; }); if (!known) continue;
      const text = this.fill(p.text, values); best = { weight: p.weight, text: p.tail ? rest + text : text + rest };
    }
    return best?.text ?? null;
  }

  /** „ace, king and queen“ */
  #list(en, depth) {
    const m = /^(.+)(?<!,)(,? (and|or) )(.+?)$/.exec(en); const parts = m && !/[.!?:]/.test(en) ? [...m[1].split(', '), m[4]] : !/[.!?:]/.test(en) && en.includes(', ') ? en.split(', ') : null; if (!parts || parts.length > 12) return null;
    const done = parts.map((x) => this.find(x, depth + 1)); if (done.some((x) => x == null)) return null; if (!m) return done.join(', ');
    try { return new Intl.ListFormat(this.info.locale, { type: m[3] === 'or' ? 'disjunction' : 'conjunction' }).format(done); } catch { return `${done.slice(0, -1).join(', ')} ${m[3]} ${done.at(-1)}`; }
  }

  /** Derselbe Satz ohne Punkt, Ausrufe- oder Fragezeichen */
  #stop(en, depth) { const z = /[.!?…,:;]+$/.exec(en)?.[0]; const t = z && z.length < en.length ? this.find(en.slice(0, -z.length), depth + 1) : null; return t == null ? null : this.#wrap('', t, z); }
  #wrap(a, t, z) { const mark = /^[!?]+$/.exec(z)?.[0]; if (this.lang === 'fr' && /^[!?:;]/.test(z)) return `${a}${t}\u00a0${z}`; return mark && this.lang === 'es' && !/[¡¿]/.test(a) ? `${a}${mark[0] === '!' ? '¡' : '¿'}${t}${mark}` : a + t + z; }

  /** „Spades ×2“, „Diamonds are trumps!“: Zeichen drumherum bleiben stehen */
  #bare(en, depth) {
    const [, lead, core, trail] = /^((?:\{s\d\}|[^\p{L}{}])*)(.*?)((?:\{s\d\}|[^\p{L}{}])*)$/su.exec(en);
    const stop = this.#stop(en, depth); if (stop != null) return stop;
    for (const [a, x, z] of [['', lead + core, trail], [lead, core + trail, ''], [lead, core, trail]]) if (a || z) { const t = this.find(x, depth + 1); if (t != null) return this.#wrap(a, t, z); }
    return null;
  }

  /** Mehrere Sätze oder „Name: Text“, zusammengesetzt aus Bekanntem. */
  #pieces(en, depth) {
    // An jeder Fuge in zwei Teile: vorn so viel wie möglich, das Ende übersetzt sich genauso
    for (const [cut, glue] of [[/(?<=[.!?])(?<!\bno\.) +/g, ' '], [/; /g, '; '], [/ · /g, ' · '], [/(?<=:) +/g, ' '], [/ \+ /g, ' + '], [/(?<=,) +/g, ' '], [/ (?=\()/g, ' ']]) for (const m of [...en.matchAll(cut)].reverse()) {
      const head = this.#head(en.slice(0, m.index), depth + 1); if (head == null) continue; const tail = this.find(en.slice(m.index + m[0].length), depth + 1); if (tail != null) return head + glue + tail;
    }
    const inner = /^\((.+)\)$/.exec(en); if (inner) { const t = this.find(inner[1], depth + 1); return t == null ? null : `(${t})`; }
    return null;
  }
  /** Teil vor einer Fuge, mit oder ohne das Zeichen am Ende */
  #head(en, depth) { const t = this.find(en, depth); if (t != null) return t; const end = /[,:]$/.exec(en)?.[0]; const bare = end && this.find(en.slice(0, -1), depth); return bare == null || !end ? null : `${bare}${this.lang === 'fr' && end === ':' ? '\u00a0' : ''}${end}`; }

  /** „two sevens“, „Kontra four kings“, „Clubs ace, nine“: Das Spiel stellt zwei bekannte Wörter nebeneinander. */
  #pair(en, depth) {
    const code = /^([A-Z]\d) (.+)$/s.exec(en); if (code) { const t = this.find(code[2], depth + 1); return t == null ? null : `${code[1]} ${t}`; }   // Quartett: „A1 not {s3}“
    const m = /^(\p{L}+) (.+)$/su.exec(en); const kind = m && BEFORE[m[1].toLowerCase()]; if (!kind) return null; const b = this.find(m[2], depth + 1); let a = kind === 'raise' ? m[1] : this.find(m[1], depth + 1); const { forms = {}, two } = this.info;
    if (a != null && b != null) { const k = this.kind(b); const n = m[1].toLowerCase(); const x = n === 'one' ? (forms.un || forms.um)?.[k % 2]?.trim() : n === 'two' && two ? two[k % 2] : null; if (x) a = a[0] === a[0].toUpperCase() ? x[0].toUpperCase() + x.slice(1) : x; }
    return a == null || b == null ? null : `${a}${kind === 'suit' ? (this.lang === 'fr' ? '\u00a0: ' : ': ') : ' '}${b}`;
  }

  /** „The ace must go …“ steht im Wörterbuch hinter „Your turn: “ */
  #turn(en, order) { const long = `Your turn: ${en[0].toLowerCase()}${en.slice(1)}`; for (const a of order) { const t = a.words.get(long); const cut = t?.indexOf(': ') ?? -1; if (cut > 0) return t[cut + 2].toUpperCase() + t.slice(cut + 3); } return null; }

  /** „S P O O“: So viel vom Wort SPOONS hat jemand schon. */
  #letters(en, order) {
    if (!/^[A-Z]( [A-Z])+$/.test(en)) return null; const got = en.replaceAll(' ', ''); for (const a of order) for (const [w, t] of a.words) if (w.length > 2 && w.length < 12 && /^[A-Z]+$/.test(w) && w.startsWith(got) && /^\p{Lu}+$/u.test(t)) return [...t].slice(0, got === w ? t.length : Math.min(t.length - 1, Math.round((t.length * got.length) / w.length))).join(' ');
    return null;
  }

  /** Zahlwörter jenseits der Zwölf als Ziffern: „Fifty-one“ → 51 */
  #number(en) { const m = /^(?:(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-(one|two|three|four|five|six|seven|eight|nine))?|(thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen))$/i.exec(en); if (!m) return null; const at = (list, w) => list.split(' ').indexOf(w.toLowerCase()); return String(m[3] ? 13 + at('thirteen fourteen fifteen sixteen seventeen eighteen nineteen', m[3]) : 20 + 10 * at('twenty thirty forty fifty sixty seventy eighty ninety', m[1]) + (m[2] ? 1 + at('one two three four five six seven eight nine', m[2]) : 0)); }

  /** Satzanfang groß, im Wörterbuch klein */
  #small(en, depth) { const low = en[0].toLowerCase(); if (low === en[0]) return null; const t = this.find(low + en.slice(1), depth + 1); return t == null ? null : t[0].toUpperCase() + t.slice(1); }

  /** 0 männlich, 1 weiblich, 2 und 3 die Mehrzahl. Es zählt das erste bekannte Wort vor dem ersten „de“ oder „con“: bei „rey de corazones“ der König. */
  kind(text) { for (const w of String(text).toLowerCase().split(/ (?:de|du|des|del|d’|do|da|dos|das|con|com|avec|sin|sem|sans) /)[0].split(/[^\p{L}]+/u)) if (this.kinds.has(w)) return this.kinds.get(w); return 0; }

  fill(text, values) {
    return text.replace(FILL, (all, end, form, n) => {
      let v = values[n]; if (v === undefined) return all; if (end) return this.info.end?.[this.kind(v)] ?? ''; if (!form) return v;
      const { forms, bare = {}, has } = this.info; const name = form.toLowerCase(); const f = forms?.[name]; if (!f) return v; let k = this.kind(v); const up = (x) => (form[0] === form[0].toUpperCase() ? x[0].toUpperCase() + x.slice(1) : x);
      // Der Wert bringt schon einen Artikel mit: „la reina“ verliert ihn, „una pareja“ und „más que siete“ behalten ihn
      if (has?.keep.test(v)) return up((this.lang === 'fr' && bare[name] === 'de ' && this.info.vowel.test(v) ? 'd’' : bare[name] || '') + v); const the = has?.drop.exec(v); if (the) { v = v.slice(the[0].length); const own = forms[Object.keys(forms)[0]].indexOf(the[0].toLowerCase()); if (own >= 0 && own < 4) k = own; }
      let art = f[k]; if (k < 2 && f[4] && this.info.vowel?.test(String(v))) art = typeof f[4] === 'string' ? f[4] : k === 0 ? f[4].m : art;
      return up(art) + v;
    });
  }

  /**
   * Farben und Bilder an das Kartenset anpassen: „la reina de picas“ → „el Ober de hojas“.
   * names: { C: { en: 'Acorns' }, Q: … } wie im Kartenset. Der Artikel davor richtet sich nach dem neuen Wort.
   */
  deck(text, names) {
    const { cards, decks = {}, forms = {} } = this.info; const kindOf = (w, many) => (w[2].length > 1 ? ['mp', 'fp'].indexOf(w[2]) + 2 : 'mf'.indexOf(w[2]) + (many ? 2 : 0)); const slots = [];
    for (const k of 'CSHDJQ') {
      const name = names[k]; const en = typeof name === 'string' ? name : name?.en; if (!en) continue;
      const old = cards?.[k] || [this.say(PLAIN[k][0]), this.say(PLAIN[k][1]), 'm']; let now = decks[en];
      if (!now) { if (cards && KNOWN.has(en)) continue; const own = (typeof name === 'object' && name[this.lang]) || this.say(en); now = [own, own, 'm']; if (own === en && KNOWN.has(en)) continue; }
      if (now[0] === old[0]) continue;
      for (const many of old[0] === old[1] ? [true] : [true, false]) {
        const from = kindOf(old, many); const to = kindOf(now, many); const word = now[many ? 0 : 1]; const arts = Object.values(forms).filter((f) => f[from] !== f[to] || f[4]);
        const before = arts.length ? `(?:(${arts.flatMap((f) => [f[from], ...(from < 2 && typeof f[4] === 'string' ? [f[4]] : [])]).sort((a, b) => b.length - a.length).join('|')}))?` : '()';
        text = text.replace(new RegExp(`(?<![\\p{L}])${before}(${old[many ? 0 : 1]})(?![\\p{L}\\u0002])`, 'giu'), (all, art, w) => {
          let put = ''; if (art) { const f = arts.find((x) => x[from] === art.toLowerCase() || x[4] === art.toLowerCase()); put = f ? (to < 2 && f[4] && this.info.vowel?.test(word) ? (typeof f[4] === 'string' ? f[4] : to === 0 ? f[4].m : f[to]) : f[to]) : art; if (art[0] !== art[0].toLowerCase()) put = put[0].toUpperCase() + put.slice(1); }
          return put + (w[0] !== w[0].toLowerCase() ? word[0].toUpperCase() + word.slice(1) : word) + '\u0002';   // die Marke schützt vor doppeltem Tauschen
        });
      }
    }
    return text.replaceAll('\u0002', '');
  }

  /** Regeltext: Zeile für Zeile, die Zeichen für Überschriften und Aufzählungen bleiben. */
  rules(md) { return md.split('\n').map((x) => { const [mark, text] = line(x); return text ? mark + this.say(text) : x; }).join('\n'); }
}
