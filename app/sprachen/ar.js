/*
 * Arabisch, von rechts nach links. Farben tragen immer den Artikel: „ملك القلوب“.
 * {al:0} macht den Wert bestimmt, {li:0} setzt „für“ davor (ل + ال wird لل). {~a:0} ة, {~t:0} ت am Verb, {~y:0} ي oder ت vor dem Verb, {~h:0} ه oder ها.
 * Zahlen: {#0:null|eins|zwei|3 bis 10|11 bis 99|ab 100}, # steht für die Zahl.
 */
const DEFINITE = /^ال| ال/u;   // „ملك القلوب“ ist durch die Farbe schon bestimmt
const form = (v, name) => { const s = String(v); if (/^[\dA-Za-z{+−-]/.test(s)) return name === 'li' ? `لـ ${s}` : s; const the = DEFINITE.test(s) ? s : `ال${s}`; return name === 'al' ? the : the.startsWith('ال') ? `لل${the.slice(2)}` : `ل${s}`; };
/** Namen und Zahlen mit Vorzeichen laufen für sich, sonst springen Zeichen daneben auf die falsche Seite. Zeilen ganz ohne Arabisch bekommen vorn das unsichtbare Zeichen für „von rechts“. */
const keep = (x) => (!/\p{Script=Arabic}|\{s\d\}/u.test(x) ? x : `${/\p{Script=Arabic}/u.test(x) ? '' : '\u200f'}${x.replace(/(?<!\u2068)\{s\d\}/g, '\u2068$&\u2069').replace(/(?<![\d\p{L}\u2066.,/])(?:[+−-]\d[\d.,]*\d|[+−-]\d|\d+(?:[/:×-]\d+)+)(?![\d\u2069])/gu, '\u2066$&\u2069')}`);
/** Arabische Satzzeichen, wo der Text davor arabisch ist */
const marks = (x) => (!/\p{Script=Arabic}|\{s\d\}/u.test(x) ? x : x.replace(/ ?,(?=\s|$)/g, '،').replace(/ ?;(?=\s|$)/g, '؛').replace(/(?<=[\p{Script=Arabic}\d)”»%}!\u2069])\?/gu, '؟'));
/** „2 ملوك“ → „ملكان“, „1 سبعات“ → „سبعة واحدة“, „12 أكلات“ → „12 أكلة“: Zahl und Wort kommen hier aus zwei Teilen. Farben nach einer Zahl ohne Artikel: „1 ديناري“. */
const COUNTED = { آسات: ['آس', 'آسان'], ملوك: ['ملك', 'ملكان'], أولاد: ['ولد', 'ولدان'], جوكرات: ['جوكر', 'جوكران'], ملكات: ['ملكة', 'ملكتان'], عشرات: ['عشرة', 'عشرتان'], تسعات: ['تسعة', 'تسعتان'], ثمانيات: ['ثمانية', 'ثمانيتان'], سبعات: ['سبعة', 'سبعتان'], ستات: ['ستة', 'ستتان'], خمسات: ['خمسة', 'خمستان'], أربعات: ['أربعة', 'أربعتان'], ثلاثات: ['ثلاثة', 'ثلاثتان'], أكلات: ['أكلة', 'أكلتان'], ثلاثيات: ['ثلاثية', 'ثلاثيتان'], أزواج: ['زوج', 'زوجان'] };
const counted = (x) => (!/\d/.test(x) ? x : x.replace(/(?<![\d\p{L}.,/×+−-])(\d+) (\p{Script=Arabic}+)( زائدة)?(?![\p{L}\p{M}])/gu, (all, n, w, more = '', at) => {
  const k = Number(n); const after = /(?<!\p{L})(?:من|عن|في|على|إلى|مع|ضد) $/u.test(x.slice(0, at)); if (w === 'الحكم') return k === 1 ? 'ورقة حكم واحدة' : k === 2 ? 'ورقتا حكم' : `${n} ${k > 10 || !k ? 'ورقة' : 'أوراق'} حكم`; const suit = /^ال(سباتي|بستوني|ديناري)$/.exec(w)?.[1] ?? (w === 'القلوب' ? 'قلوب' : null); if (suit) return `${n} ${suit}${more}`; const many = COUNTED[w] ? w : Object.keys(COUNTED).find((m) => COUNTED[m][0] === w); if (!many || (!COUNTED[w] && k !== 1)) return all; const [one, two] = COUNTED[many]; const f = one.endsWith('ة');
  return k === 1 ? `${one}${more} واحد${f ? 'ة' : ''}` : k === 2 ? `${after ? two.replace(/ان$/, 'ين') : two}${more && ' زائدتان'}` : k > 10 ? `${n} ${one}${f || one === 'زوج' ? '' : 'ًا'}${more}` : all;
}));
const contract = (x) => x.replace(/(السباتي|البستوني|القلوب|الديناري) (فينتس|غاير)(?!\p{L})/gu, '$2 $1').replace(/(\d) s(?![\p{L}])/gu, '$1 ث');
export default { name: 'العربية', dir: 'rtl', slash: true, range: '{0} إلى {1}', flat: true, locale: 'ar-u-nu-latn', html: 'ar', fonts: ['ar-handjet', 'ar-naskh'], edge: '\\p{L}\\p{M}', mend: [contract, counted, marks, keep],
  ranks: { two: 'اثنان', three: 'ثلاثة', four: 'أربعة', five: 'خمسة', six: 'ستة', seven: 'سبعة', eight: 'ثمانية', nine: 'تسعة', ten: 'عشرة' },
  numbers: { لا: 0, بلا: 0, واحد: 1, واحدة: 1, اثنان: 2, اثنتان: 2, ثلاثة: 3, ثلاث: 3, أربعة: 4, أربع: 4, خمسة: 5, خمس: 5, ستة: 6, ست: 6, سبعة: 7, سبع: 7, ثمانية: 8, ثماني: 8, تسعة: 9, تسع: 9, عشرة: 10, عشر: 10 },
  spell: true, caseOf: ['', 'al', 'li'], decline: form, end: ['', 'ة', 'ة', 'ة'], ends: { t: ['', 'ت', 'ت', 'ت'], y: ['ي', 'ت', 'ت', 'ت'], h: ['ه', 'ها', 'ها', 'ها'] },
  cards: { C: ['السباتي', 'السباتي', 'm'], S: ['البستوني', 'البستوني', 'm'], H: ['القلوب', 'القلوب', 'f'], D: ['الديناري', 'الديناري', 'm'], J: ['أولاد', 'ولد', 'm'], Q: ['ملكات', 'ملكة', 'f'] },
  decks: { Acorns: ['البلوط', 'البلوط', 'm'], Leaves: ['الأوراق الخضراء', 'الأوراق الخضراء', 'f'], Bells: ['الأجراس', 'الأجراس', 'f'], Shields: ['الدروع', 'الدروع', 'f'], Roses: ['الورود', 'الورود', 'f'], Batons: ['العصي', 'العصي', 'f'], Swords: ['السيوف', 'السيوف', 'f'], Cups: ['الكؤوس', 'الكؤوس', 'f'], Coins: ['الدنانير', 'الدنانير', 'f'], Knight: ['فرسان', 'فارس', 'm'], Ober: ['أوبر', 'أوبر', 'm'], Unter: ['أونتر', 'أونتر', 'm'], Under: ['أوندر', 'أوندر', 'm'] },
  gender: { m: 'ملك آس ولد جوكر', f: 'ملكة ورقة أكلة جولة مباراة لعبة كومة قاعدة خلية مجموعة تشكيلة نقطة مزايدة طاولة صورة عملة', mp: 'ملوك', fp: 'أوراق أكلات جولات آسات ملكات صور نقاط' } };
