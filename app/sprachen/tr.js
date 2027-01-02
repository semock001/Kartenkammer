/*
 * Türkisch. Fälle hängen als Endung am Wort und richten sich nach seinem letzten Vokal: „kupa papazı“, „maça kızını“,
 * „7’yi“. {i:0} Akkusativ, {e:0} Dativ, {in:0} Genitiv, {de:0} Lokativ, {den:0} Ablativ, {le:0} „mit“, {si:0} Besitz.
 */
const SUITS = 'kupa|maça|sinek|karo|koz|palamut|yaprak|çan|kalkan|gül|sopa|kılıç|kadeh|altın';
const OWNED = new RegExp(`(?:^|\\s)(?:${SUITS}) [\\p{L}\\d’]+[ıiuü]$`, 'iu');   // „kupa papazı“ trägt die Besitzendung schon
const ENDS = new Set('oyuncu kartı|kart sayısı|puan farkı'.split('|'));
const READ = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz']; const TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
const LETTERS = { A: 'as', K: 'ka', Q: 'kü', J: 'je', F: 'fe' };
/** Wie eine Zahl am Ende gelesen wird, davon hängt die Endung ab: 7 → yedi, 40 → kırk, 100 → yüz */
const spoken = (n) => { const d = n.replace(/\D/g, ''); const z = /0+$/.exec(d)?.[0].length ?? 0; if (!Number(d)) return READ[0]; if (z === 0) return READ[Number(d.at(-1))]; if (z === 1) return TENS[Number(d.at(-2))]; return z === 2 ? 'yüz' : z < 6 ? 'bin' : 'milyon'; };
const SOFT = { renk: 'reng', kılıç: 'kılıc', grup: 'grub', yok: 'yok', ek: 'ek' };
const low = (x) => x.toLocaleLowerCase('tr');

const one = (v, form) => {
  const word = /[\p{L}\d]+$/u.exec(v)?.[0]; if (!word) return v; if (form === 'le' && low(word) === 'as') return `${v} ile`;   // „asla“ hieße „niemals“
  const sign = /\d$/.test(word) ? spoken(/\d[\d.,]*$/.exec(v)?.[0] ?? word) : LETTERS[word] ?? null; const read = low(sign ?? word); const owned = !sign && (OWNED.test(v) || ENDS.has(low(v)));
  const vowel = [...read].reverse().find((c) => 'aıoueiöü'.includes(c)) ?? 'i'; const back = 'aıou'.includes(vowel); const round = 'ouöü'.includes(vowel); const open = /[aıoueiöü]$/.test(read); const hard = /[fstkçşhp]$/.test(read);
  const I = back ? (round ? 'u' : 'ı') : round ? 'ü' : 'i'; const A = back ? 'a' : 'e';
  const tail = { i: owned ? `n${I}` : open ? `y${I}` : I, e: owned ? `n${A}` : open ? `y${A}` : A, in: open ? `n${I}n` : `${I}n`, de: owned ? `nd${A}` : `${hard ? 't' : 'd'}${A}`, den: owned ? `nd${A}n` : `${hard ? 't' : 'd'}${A}n`, le: open ? `yl${A}` : `l${A}`, si: owned ? '' : open ? `s${I}` : I }[form];
  if (sign) return `${v}’${tail}`; let stem = word;
  if (/^[aıoueiöü]/.test(tail) && !open) { const soft = SOFT[low(word)] ?? ([...low(word)].filter((c) => 'aıoueiöü'.includes(c)).length > 1 && low(word) === word ? word.replace(/k$/, 'ğ').replace(/ç$/, 'c').replace(/p$/, 'b') : null); if (soft) stem = word[0] + soft.slice(1); }
  return v.slice(0, -word.length) + stem + tail;
};
/** {n:0}: Hier ist die Zahl gemeint und nicht die Karte, „beş onlu“ statt „beşli onlu“ */
const NUMBER = { ikili: 'iki', üçlü: 'üç', dörtlü: 'dört', beşli: 'beş', altılı: 'altı', yedili: 'yedi', sekizli: 'sekiz', dokuzlu: 'dokuz', onlu: 'on' };
/** Bei Aufzählungen bekommt jedes Glied seine Endung: „kupa asını ve karo onlusunu“ */
export const suffix = (v, form) => (form === 'n' ? NUMBER[low(String(v))] ?? v : String(v).split(/(, | ve | veya | ya da )/).map((x, i) => (i % 2 ? x : one(x, form))).join(''));

const MANY = 'aslar|papazlar|kızlar|valeler|jokerler|onlular|dokuzlular|sekizliler|yedililer|altılılar|beşliler|dörtlüler|üçlüler|ikililer|kartlar|puanlar|eller|turlar|oyuncular|çiftler|kozlar|jetonlar|fişler|kupalar|maçalar|sinekler|karolar|resimliler|yığınlar|sütunlar|desteler|perler';
export default { name: 'Türkçe', slash: true, range: '{den:0} {e:1}', upto: '{e:1} kadar {0}', locale: 'tr-TR', ranks: { two: 'ikili', three: 'üçlü', four: 'dörtlü', five: 'beşli', six: 'altılı', seven: 'yedili', eight: 'sekizli', nine: 'dokuzlu', ten: 'onlu' },
  spell: true, caseOf: ['', 'i', 'e', 'in', 'de', 'den', 'le', 'si', 'n'], decline: suffix,
  // Nach einer Zahl steht die Einzahl: „iki kızlar“ → „iki kız“. Prozent steht vorn.
  mend: [[/yalnız(?:ca)? (bir çift|döper|üçlü) ile: ([^.!:]+?) (?=\d+ kaz)/gu, 'yalnızca $1 ($2) ile '], [new RegExp(`(?<![\\p{L}\\d.,])((?:\\d+|iki|İki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|on bir|on iki) )(${MANY})(?!\\p{L})`, 'giu'), (all, n, w) => n + w.slice(0, -3)], [/(?<!\p{L})(kupa|maça|sinek|karo) (?:wenz|geier)(?!\p{L})/giu, (all) => all.replace(/wenz|geier/, (w) => w[0].toUpperCase() + w.slice(1))], [/(\d)\.(\d+)(?= ?(?:s\b|sn|%))/g, '$1,$2'], [/(?<![\d%])(\d+(?:,\d+)?) ?%/g, '%$1']],
  cards: { C: ['sinek', 'sinek', 'm'], S: ['maça', 'maça', 'm'], H: ['kupa', 'kupa', 'm'], D: ['karo', 'karo', 'm'], J: ['valeler', 'vale', 'm'], Q: ['kızlar', 'kız', 'm'] },
  decks: { Acorns: ['palamut', 'palamut', 'm'], Leaves: ['yaprak', 'yaprak', 'm'], Bells: ['çan', 'çan', 'm'], Shields: ['kalkan', 'kalkan', 'm'], Roses: ['gül', 'gül', 'm'], Batons: ['sopa', 'sopa', 'm'], Swords: ['kılıç', 'kılıç', 'm'], Cups: ['kadeh', 'kadeh', 'm'], Coins: ['altın', 'altın', 'm'], Knight: ['atlılar', 'atlı', 'm'], Ober: ['oberler', 'ober', 'm'], Unter: ['unterler', 'unter', 'm'], Under: ['underler', 'under', 'm'] } };
