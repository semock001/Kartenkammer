/*
 * Arabisch, von rechts nach links. Farben tragen immer den Artikel: „ملك القلوب“.
 * {al:0} macht den Wert bestimmt, {li:0} setzt „für“ davor (ل + ال wird لل). {~a:0} ة, {~t:0} ت am Verb, {~y:0} ي oder ت vor dem Verb, {~h:0} ه oder ها.
 * Zahlen: {#0:null|eins|zwei|3 bis 10|11 bis 99|ab 100}, # steht für die Zahl.
 */
const DEFINITE = /^ال| ال/u;   // „ملك القلوب“ ist durch die Farbe schon bestimmt
const form = (v, name) => { const s = String(v); if (/^[\dA-Za-z{+−-]/.test(s)) return name === 'li' ? `لـ ${s}` : s; const the = DEFINITE.test(s) ? s : `ال${s}`; return name === 'al' ? the : the.startsWith('ال') ? `لل${the.slice(2)}` : `ل${s}`; };
/** Namen und Zahlen mit Vorzeichen laufen für sich, sonst springen Zeichen daneben auf die falsche Seite */
const keep = (x) => (!/\p{Script=Arabic}/u.test(x) ? x : x.replace(/(?<!\u2068)\{s\d\}/g, '\u2068$&\u2069').replace(/(?<![\d\u2066.,/])(?:[+−-]\d[\d.,]*\d|[+−-]\d|\d+(?:[/:×-]\d+)+)(?![\d\u2069])/g, '\u2066$&\u2069'));
/** Arabische Satzzeichen, wo der Text davor arabisch ist */
const marks = (x) => (!/\p{Script=Arabic}/u.test(x) ? x : x.replace(/(?<=[\p{Script=Arabic}\d)”»%}\u2069]) ?,(?=\s|$)/gu, '،').replace(/(?<=[\p{Script=Arabic}\d)”»%}\u2069]) ?;(?=\s|$)/gu, '؛').replace(/(?<=[\p{Script=Arabic}\d)”»%}!\u2069])\?/gu, '؟'));
export default { name: 'العربية', dir: 'rtl', slash: true, range: '{0} إلى {1}', flat: true, locale: 'ar-u-nu-latn', html: 'ar', fonts: ['ar-handjet', 'ar-naskh'], edge: '\\p{L}\\p{M}', mend: [marks, keep],
  ranks: { two: 'اثنان', three: 'ثلاثة', four: 'أربعة', five: 'خمسة', six: 'ستة', seven: 'سبعة', eight: 'ثمانية', nine: 'تسعة', ten: 'عشرة' },
  numbers: { لا: 0, بلا: 0, واحد: 1, واحدة: 1, اثنان: 2, اثنتان: 2, ثلاثة: 3, ثلاث: 3, أربعة: 4, أربع: 4, خمسة: 5, خمس: 5, ستة: 6, ست: 6, سبعة: 7, سبع: 7, ثمانية: 8, ثماني: 8, تسعة: 9, تسع: 9, عشرة: 10, عشر: 10 },
  caseOf: ['', 'al', 'li'], decline: form, end: ['', 'ة', 'ة', 'ة'], ends: { t: ['', 'ت', 'ت', 'ت'], y: ['ي', 'ت', 'ت', 'ت'], h: ['ه', 'ها', 'ها', 'ها'] },
  cards: { C: ['السباتي', 'السباتي', 'm'], S: ['البستوني', 'البستوني', 'm'], H: ['القلوب', 'القلوب', 'f'], D: ['الديناري', 'الديناري', 'm'], J: ['أولاد', 'ولد', 'm'], Q: ['ملكات', 'ملكة', 'f'] },
  decks: { Acorns: ['البلوط', 'البلوط', 'm'], Leaves: ['الأوراق الخضراء', 'الأوراق الخضراء', 'f'], Bells: ['الأجراس', 'الأجراس', 'f'], Shields: ['الدروع', 'الدروع', 'f'], Roses: ['الورود', 'الورود', 'f'], Batons: ['العصي', 'العصي', 'f'], Swords: ['السيوف', 'السيوف', 'f'], Cups: ['الكؤوس', 'الكؤوس', 'f'], Coins: ['الدنانير', 'الدنانير', 'f'], Knight: ['فرسان', 'فارس', 'm'], Ober: ['أوبر', 'أوبر', 'm'], Unter: ['أونتر', 'أونتر', 'm'], Under: ['أوندر', 'أوندر', 'm'] },
  gender: { f: 'ملكة ورقة أكلة جولة مباراة لعبة كومة قاعدة خلية مجموعة تشكيلة نقطة مزايدة طاولة صورة عملة', mp: 'ملوك', fp: 'أوراق أكلات جولات آسات ملكات صور نقاط' } };
