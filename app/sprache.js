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
 * Zahlen: {#0:karta|karte|karata} setzt das Wort ein, das zur Zahl in {0} passt (Reihenfolge wie Intl.PluralRules).
 * Fälle: {a:0} setzt den Wert in einen anderen Fall, wo die Sprache cases hat (Serbisch).
 *
 * Diese Datei kennt weder Oberfläche noch Speicher, die Werkzeuge in tools/ benutzen sie genauso.
 */

/**
 * Eingebaute Sprachen. locale: für Datum und Zahlen. forms: Artikel für männlich, weiblich, Mehrzahl männlich, weiblich.
 * mend: Nachbesserungen am fertigen Satz, als [Muster, Ersatz] oder Funktion. cards: Farben und Bilder in Mehrzahl und Einzahl mit Geschlecht. decks: wie sie auf anderen Kartenbildern heißen,
 * Schlüssel ist der englische Name aus dem Kartenset („Acorns“). Was hier fehlt, heißt dort genauso.
 * slash: „3 von 10“ als 3/10, weil „{0} of {1}“ dort eine Karte ist. html: für das lang-Attribut. fonts: eigene Schriften in assets/fonts/sprachen/, eingebunden in app/styles/base.css.
 * count: Was zwischen Zahlwort und Karte steht („三张K“). edge: Zeichen, die zum Wort gehören, '' wenn Endungen direkt anhängen.
 * headLast: Das Hauptwort steht hinten („पान की बेगम“). cases: Wörter in ihren Fällen, Nominativ, dann in der Reihenfolge von caseOf.
 */
import ar from './sprachen/ar.js';
import ca from './sprachen/ca.js';
import it from './sprachen/it.js';
import tr from './sprachen/tr.js';

const MARKS = '\\p{L}\\p{M}';
/** Chinesisch: Satzzeichen in voller Breite, keine Leerzeichen außer um lateinische Namen */
const chinese = (x) => (!/\p{Script=Han}/u.test(x) ? x : x.replace(/(?<=[\p{Script=Han}”）}%]|\p{Script=Han}[^.。]*\d)\.(?=\s|$)/gu, '。').replace(/, /g, '，').replace(/: |:$/g, '：').replace(/; /g, '；').replace(/ ?\(([^()]*)\)/g, '（$1）').replace(/(?<=[\p{Script=Han}”）}\d])([!?])/gu, (c) => (c === '!' ? '！' : '？'))
  .replace(/(?<=[，。！？：；、（）“”…]) +| +(?=[，。！？：；、（）”…])/g, '').replace(/(?<=\p{Script=Han}) +(?=[\p{Script=Han}\d]|\{s\d|[AKQJ](?![A-Za-z]))|(?<=[\d}]|(?<![A-Za-z])[AKQJ]) +(?=\p{Script=Han})/gu, ''));
/** Hindi und Bengalisch: । am Satzende */
const danda = [/(?<=[\p{Script=Devanagari}\p{Script=Bengali})”%])\.(?=\s|$)/gu, '।'];
/** Serbisch: Nominativ, Akkusativ, Genitiv, Dativ, Instrumental */
const SR = Object.fromEntries(`kralj kralja kralja kralju kraljem|dama damu dame dami damom|žandar žandara žandara žandaru žandarom|kec keca keca kecu kecom|karta kartu karte karti kartom|džoker džokera džokera džokeru džokerom|desetka desetku desetke desetki desetkom|devetka devetku devetke devetki devetkom|osmica osmicu osmice osmici osmicom|sedmica sedmicu sedmice sedmici sedmicom|šestica šesticu šestice šestici šesticom|petica peticu petice petici peticom|četvorka četvorku četvorke četvorki četvorkom|trojka trojku trojke trojki trojkom|dvojka dvojku dvojke dvojki dvojkom|slika sliku slike slici slikom|boja boju boje boji bojom|grupa grupu grupe grupi grupom|kombinacija kombinaciju kombinacije kombinaciji kombinacijom|gomila gomilu gomile gomili gomilom|kolona kolonu kolone koloni kolonom|ruka ruku ruke ruci rukom|štih štih štiha štihu štihom|niz niz niza nizu nizom|par par para paru parom|adut adut aduta adutu adutom|talon talon talona talonu talonom|tref tref trefa trefu trefom|pik pik pika piku pikom|herc herc herca hercu hercom|karo karo kara karu karom|kraljevi kraljeve kraljeva kraljevima kraljevima|dame dame dama damama damama|žandari žandare žandara žandarima žandarima|kečevi kečeve kečeva kečevima kečevima|karte karte karata kartama kartama|džokeri džokere džokera džokerima džokerima|desetke desetke desetki desetkama desetkama|devetke devetke devetki devetkama devetkama|osmice osmice osmica osmicama osmicama|sedmice sedmice sedmica sedmicama sedmicama|šestice šestice šestica šesticama šesticama|petice petice petica peticama peticama|četvorke četvorke četvorki četvorkama četvorkama|trojke trojke trojki trojkama trojkama|dvojke dvojke dvojki dvojkama dvojkama|štihovi štihove štihova štihovima štihovima|aduti adute aduta adutima adutima|parovi parove parova parovima parovima|slike slike slika slikama slikama|ober obera obera oberu oberom|unter untera untera unteru unterom|under undera undera underu underom|konjanik konjanika konjanika konjaniku konjanikom|žir žir žira žiru žirom|list list lista listu listom|zvono zvono zvona zvonu zvonom|štit štit štita štitu štitom|ruža ružu ruže ruži ružom|štap štap štapa štapu štapom|mač mač mača maču mačem|pehar pehar pehara peharu peharom|zlatnik zlatnik zlatnika zlatniku zlatnikom`.split('|').map((l) => l.split(' ')).map((l) => [l[0], l]));
/** „tri kraljevi“ → „tri kralja“, „pet kraljevi“ → „pet kraljeva“, „dva dame“ → „dve dame“ */
const SR_ONE = { kraljevi: 'kralj', dame: 'dama', žandari: 'žandar', kečevi: 'kec', karte: 'karta', džokeri: 'džoker', desetke: 'desetka', devetke: 'devetka', osmice: 'osmica', sedmice: 'sedmica', šestice: 'šestica', petice: 'petica', četvorke: 'četvorka', trojke: 'trojka', dvojke: 'dvojka', štihovi: 'štih', aduti: 'adut', parovi: 'par', slike: 'slika' };
const serbian = [new RegExp(`(?<![\\p{L}\\d.,])(jedan|jedna|dva|dve|tri|četiri|pet|šest|sedam|osam|devet|deset|jedanaest|dvanaest|\\d+) (${Object.keys(SR_ONE).join('|')})(?!\\p{L})`, 'giu'), (all, n, many) => {
  const one = SR_ONE[many.toLowerCase()]; const f = one.endsWith('a'); const low = n.toLowerCase(); const big = n[0] !== n[0].toLowerCase(); const k = /^(jedan|jedna)$/.test(low) ? 0 : /^(dva|dve|tri|četiri)$/.test(low) ? 1 : /^\d/.test(low) ? ['one', 'few', 'other'].indexOf(new Intl.PluralRules('sr').select(Number(low))) : 2;
  const num = k === 0 && /^j/.test(low) ? (f ? 'jedna' : 'jedan') : /^dv[ae]$/.test(low) ? (f ? 'dve' : 'dva') : low; return `${big ? num[0].toUpperCase() + num.slice(1) : num} ${k === 0 ? one : k === 1 ? SR[one][2] : SR[many.toLowerCase()][2]}`;
}];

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
  id: { name: 'Bahasa Indonesia', slash: true, range: '{0} sampai {1}', locale: 'id-ID', mend: [[/(\d)\.(\d+)(?= ?[s%])/g, '$1,$2']],
    cards: { C: ['keriting', 'keriting', 'm'], S: ['sekop', 'sekop', 'm'], H: ['hati', 'hati', 'm'], D: ['wajik', 'wajik', 'm'], J: ['jack', 'jack', 'm'], Q: ['ratu', 'ratu', 'm'] },
    decks: { Acorns: ['biji ek', 'biji ek', 'm'], Leaves: ['daun', 'daun', 'm'], Bells: ['lonceng', 'lonceng', 'm'], Shields: ['perisai', 'perisai', 'm'], Roses: ['mawar', 'mawar', 'm'], Batons: ['tongkat', 'tongkat', 'm'], Swords: ['pedang', 'pedang', 'm'], Cups: ['piala', 'piala', 'm'], Coins: ['koin', 'koin', 'm'], Knight: ['kesatria', 'kesatria', 'm'], Ober: ['Ober', 'Ober', 'm'], Unter: ['Unter', 'Unter', 'm'], Under: ['Under', 'Under', 'm'] } },
  zh: { name: '简体中文', slash: true, range: '{0}到{1}', flat: true, locale: 'zh-CN', ranks: { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' }, html: 'zh-Hans', fonts: ['zh-fusion'], mend: [chinese], count: '张', edge: '',
    cards: { C: ['梅花', '梅花', 'm'], S: ['黑桃', '黑桃', 'm'], H: ['红桃', '红桃', 'm'], D: ['方块', '方块', 'm'], J: ['J', 'J', 'm'], Q: ['Q', 'Q', 'm'] },
    decks: { Acorns: ['橡果', '橡果', 'm'], Leaves: ['叶子', '叶子', 'm'], Bells: ['铃铛', '铃铛', 'm'], Shields: ['盾牌', '盾牌', 'm'], Roses: ['玫瑰', '玫瑰', 'm'], Batons: ['棍棒', '棍棒', 'm'], Swords: ['宝剑', '宝剑', 'm'], Cups: ['圣杯', '圣杯', 'm'], Coins: ['金币', '金币', 'm'], Knight: ['骑士', '骑士', 'm'], Ober: ['Ober', 'Ober', 'm'], Unter: ['Unter', 'Unter', 'm'], Under: ['Under', 'Under', 'm'] } },
  hi: { name: 'हिन्दी', slash: true, range: '{0} से {1}', flat: true, locale: 'hi-IN', ranks: { two: 'दुक्का', three: 'तिक्का', four: 'चौका', five: 'पंजा', six: 'छक्का', seven: 'सत्ता', eight: 'अट्ठा', nine: 'नहला', ten: 'दहला' }, fonts: ['hi-teko', 'hi-tiro'], edge: MARKS, headLast: true, mend: [danda, [/(इक्क|पत्त|सत्त|अट्ठ|नहल|दहल|दुक्क|तिक्क|चौक|पंज|छक्क|सिक्क|डंड|प्याल)ा(?= (?:को|से|का|की|के|में|पर|ने|तक)(?![\p{L}\p{M}]))/gu, '$1े'], [/(?<![\p{L}\p{M}])का(?= [\p{L}\p{M}\d]+ (?:को|से|का|की|के|में|पर|ने|तक)(?![\p{L}\p{M}]))/gu, 'के'], [/(?<![\d.,])1 (पत्त|सिक्क)े(?![\p{L}\p{M}])/gu, '1 $1ा']],
    forms: { ka: ['का ', 'की ', 'के ', 'की '] }, end: ['ा', 'ी', 'े', 'ी'],
    cards: { C: ['चिड़ी', 'चिड़ी', 'f'], S: ['हुकुम', 'हुकुम', 'm'], H: ['पान', 'पान', 'm'], D: ['ईंट', 'ईंट', 'f'], J: ['गुलाम', 'गुलाम', 'm'], Q: ['बेगम', 'बेगम', 'f'] },
    decks: { Acorns: ['बलूत', 'बलूत', 'm'], Leaves: ['पत्ती', 'पत्ती', 'f'], Bells: ['घंटी', 'घंटी', 'f'], Shields: ['ढाल', 'ढाल', 'f'], Roses: ['गुलाब', 'गुलाब', 'm'], Batons: ['डंडा', 'डंडा', 'm'], Swords: ['तलवार', 'तलवार', 'f'], Cups: ['प्याला', 'प्याला', 'm'], Coins: ['सिक्का', 'सिक्का', 'm'], Knight: ['घुड़सवार', 'घुड़सवार', 'm'], Ober: ['ओबर', 'ओबर', 'm'], Unter: ['उंटर', 'उंटर', 'm'], Under: ['उंडर', 'उंडर', 'm'] },
    gender: { f: 'बेगम ट्रिक बाज़ी जोड़ी गड्डी बोली जगह चाल बारी मुहर सीट', mp: 'पत्ते इक्के सत्ते अट्ठे नहले दहले दुक्के तिक्के चौके पंजे छक्के अंक सिक्के' } },
  bn: { name: 'বাংলা', slash: true, range: '{0} থেকে {1}', flat: true, locale: 'bn-BD-u-nu-latn', html: 'bn', fonts: ['bn-mina', 'bn-tiro'], edge: '', count: 'টি ', mend: [danda, [/([\u09be-\u09cc])\u09c7র/g, '$1র'], [/\u0982\u09c7র/g, 'ঙের'], [/([\u0985-\u0994])\u09c7র/g, '$1য়ের'], [/([\dA-Za-z}”)])\u09c7র/g, '$1-এর'], [/([\dA-Za-z}”)])কে(?![\p{L}\p{M}])/gu, '$1-কে']],
    cards: { C: ['চিড়িতন', 'চিড়িতন', 'm'], S: ['ইস্কাপন', 'ইস্কাপন', 'm'], H: ['হরতন', 'হরতন', 'm'], D: ['রুইতন', 'রুইতন', 'm'], J: ['গোলাম', 'গোলাম', 'm'], Q: ['বিবি', 'বিবি', 'm'] },
    decks: { Acorns: ['ওকফল', 'ওকফল', 'm'], Leaves: ['পাতা', 'পাতা', 'm'], Bells: ['ঘণ্টা', 'ঘণ্টা', 'm'], Shields: ['ঢাল', 'ঢাল', 'm'], Roses: ['গোলাপ', 'গোলাপ', 'm'], Batons: ['লাঠি', 'লাঠি', 'm'], Swords: ['তলোয়ার', 'তলোয়ার', 'm'], Cups: ['পেয়ালা', 'পেয়ালা', 'm'], Coins: ['মুদ্রা', 'মুদ্রা', 'm'], Knight: ['ঘোড়সওয়ার', 'ঘোড়সওয়ার', 'm'], Ober: ['ওবার', 'ওবার', 'm'], Unter: ['উন্টার', 'উন্টার', 'm'], Under: ['উন্ডার', 'উন্ডার', 'm'] } },
  sr: { name: 'Srpski (latinica)', slash: true, range: '{0} do {g:1}', one: ['jedan', 'jedna'], two: ['dva', 'dve'], locale: 'sr-Latn-RS', ranks: { two: 'dvojka', three: 'trojka', four: 'četvorka', five: 'petica', six: 'šestica', seven: 'sedmica', eight: 'osmica', nine: 'devetka', ten: 'desetka' }, html: 'sr-Latn', mend: [serbian, [/(\d)\.(\d+)(?= ?[s%])/g, '$1,$2']], end: ['', 'a', 'i', 'e'], cases: SR, caseOf: ['', 'a', 'g', 'd', 'i'],
    cards: { C: ['tref', 'tref', 'm'], S: ['pik', 'pik', 'm'], H: ['herc', 'herc', 'm'], D: ['karo', 'karo', 'm'], J: ['žandari', 'žandar', 'm'], Q: ['dame', 'dama', 'f'] },
    decks: { Acorns: ['žir', 'žir', 'm'], Leaves: ['list', 'list', 'm'], Bells: ['zvono', 'zvono', 'm'], Shields: ['štit', 'štit', 'm'], Roses: ['ruža', 'ruža', 'f'], Batons: ['štap', 'štap', 'm'], Swords: ['mač', 'mač', 'm'], Cups: ['pehar', 'pehar', 'm'], Coins: ['zlatnik', 'zlatnik', 'm'], Knight: ['konjanik', 'konjanik', 'm'], Ober: ['ober', 'ober', 'm'], Unter: ['unter', 'unter', 'm'], Under: ['under', 'under', 'm'] },
    gender: { f: 'dama karta desetka devetka osmica sedmica šestica petica četvorka trojka dvojka slika boja grupa kombinacija gomila kolona ruka runda partija ponuda baza', mp: 'kraljevi žandari kečevi džokeri štihovi aduti parovi poeni žetoni novčići', fp: 'karte dame desetke devetke osmice sedmice šestice petice četvorke trojke dvojke slike boje kombinacije' } },
  it, ca, tr, ar,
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
// „9 of spades“ heißt im Türkischen und Arabischen mit Wort: maça dokuzlusu statt maça 9’u.
const DIGIT = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' };
const NUMERIC = /^(?:[\d.,+−-]+|no|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/i;
const CARDNAME = /^(?:King|Queen|Jack|Ace|Knight|Joker|Clubs|Spades|Hearts|Diamonds|Ten|Nine|Eight|Seven|Six|Five|Four|Three|Two)\b/;
const RANK = /^(?:(?:clubs|spades|hearts|diamonds) )?(?:joker|ace|king|queen|knight|jack|ten|nine|eight|seven|six|five|four|three|two)$/i;
const RANGE = /(?:^|[^\p{L}\d{}])(?:(?:ace|king|queen|knight|jack|ten|nine|eight|seven|six|five|four|three|two|[AKQJ]) to \d+|\S+ to (?:ace|king|queen|knight|jack|ten|nine|eight|seven|six|five|four|three|two|[AKQJ]))\s*$/iu;   // „8 to jack“, aber nicht „8 to 4“
const WIDE = { '.': '。', ',': '，', ':': '：', ';': '；', '!': '！', '?': '？' };
const RANKED = new Set(['briscola', 'luegen', 'dou-dizhu', 'piquet']);   // hier meint ein Zahlwort allein immer eine Karte
const COUNTS = /^ (?:cards?|of|more|\p{Ll}{3,}s)(?!\p{L})/u;
const KNOWS = 1e4;   // Muster, bei denen auch alle Werte bekannt sind, gehen immer vor
const weightOf = (en) => en.replace(HOLE, '').replace(/[^\p{L}\d]/gu, '').length;
const FILL = /\{(~?)(?:(\p{L}*):)?(\d+)\}/gu;
const COUNT = /\{#(\d+):([^{}]*)\}/g;
/** Zeile einer Regeldatei → [Zeichen davor, Text] */
export const line = (x) => { const m = /^(\s*(?:#{1,4}\s+|-\s+|\d+\.\s+)?)(.*)$/.exec(x.trimEnd()); return [m[1], m[2]]; };

/** Mehrzahlformen einer Sprache in fester Reihenfolge, für Serbisch one, few, other: 1, 2 bis 4, ab 5 */
const kindsOf = (lang) => { let have; try { have = new Intl.PluralRules(lang).resolvedOptions().pluralCategories; } catch { have = ['one', 'other']; } return ['zero', 'one', 'two', 'few', 'many', 'other'].filter((k) => have.includes(k)); };

/** Platzhalter müssen in der Übersetzung alle vorkommen, und nur sie. Gibt null zurück oder sagt, was nicht stimmt. */
export function problem(en, text, lang) {
  const want = new Set([...en.matchAll(HOLE)].map((m) => m[1])); const have = new Set(); let odd = null; const { forms = {}, caseOf = [], locale } = LANGS[lang] || {};
  const plain = text.replace(COUNT, (all, n, list) => { if (/#/.test(list)) have.add(n); if (!want.has(n) || list.split('|').length !== kindsOf(locale || lang).length) odd = all; return ''; });
  const rest = plain.replace(FILL, (all, end, form, n) => { if (!end) have.add(n); if (form && !end && !forms[form.toLowerCase()] && !caseOf.includes(form.toLowerCase())) odd = all; if (!want.has(n)) odd = all; return ''; });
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
      if (!text) continue; a.words.set(en, text); const named = /^([A-Z]\d) (\p{Lu}\p{Ll}+)$/u.exec(en);   // Quartett: aus „A1 Mottrich“ auch der Name allein
      if (named && text.startsWith(named[1]) && !a.words.has(named[2])) a.words.set(named[2], text.slice(2).trim());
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
  /** Zahlen in der Schreibweise der Sprache. „2.000“ hat die App schon so geschrieben, drei Stellen nach dem Komma gibt es nirgends. */
  #digits(en) { return /^[+−-]?\d{1,3}(?:\.\d{3})+$/.test(en) ? en : /^[+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(en) && /[.,]/.test(en) ? en.replace(/[.,]/g, (c) => (this.marks ||= (() => { const p = new Intl.NumberFormat(this.info.locale, { useGrouping: 'always' }).formatToParts(12345.6); return { ',': p.find((x) => x.type === 'group')?.value ?? '', '.': p.find((x) => x.type === 'decimal')?.value ?? '.' }; })())[c]) : en; }

  #order() { const first = [this.current, 'app'].filter((k) => this.areas.has(k)); return [...first, ...[...this.areas.keys()].filter((k) => !first.includes(k))].map((k) => this.areas.get(k)); }

  say(en) {
    if (typeof en !== 'string' || !en) return en;
    let out = this.cache.get(en); if (out === undefined) { if (this.cache.size > 6000) this.cache.clear(); out = this.loose(this.info.range ? en.replace(/(?<!\d)\d+(?: to \d+){2,}(?!\d)/g, (x) => x.replaceAll(' to ', '-')) : en) ?? en; if (out !== en || this.info.dir) { out = this.#mend(out); if (this.info.spell && /^\d+ of \p{L}/u.test(en)) out = this.#cap(out); } this.cache.set(en, out); } return out;
  }

  /** Satzanfang klein. Schriften ohne kleine Buchstaben behalten „J“ und „AI“, wie sie sind. */
  #low(t) { return this.info.flat ? t : t[0].toLocaleLowerCase(this.info.locale) + t.slice(1); }
  /** Satzanfang groß, türkisch i → İ */
  #cap(t) { return t ? t[0].toLocaleUpperCase(this.info.locale) + t.slice(1) : t; }
  #mend(out) { for (const m of this.info.mend || []) out = typeof m === 'function' ? m(out) : out.replace(m[0], m[1]); return out; }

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
    if (this.info.ranks && RANKED.has(this.current)) { const t = this.#rank(en); if (t) return t; }
    const near = order.slice(0, 2); const [c] = en; const other = c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase(); const twin = other === c ? null : other + en.slice(c.length);
    const word = (a) => { if (a.words.has(en)) return a.words.get(en); if (!twin || depth > 9 || !a.words.has(twin)) return null; const t = a.words.get(twin); return other === other.toUpperCase() ? this.#low(t) : this.#cap(t); };   // „The king“ steht vielleicht nur als „the king“ da, oder umgekehrt
    for (const a of near) if (a.words.has(en)) return a.words.get(en);
    for (const a of near) { const t = word(a); if (t !== null) return t; }
    if (/^[A-Z]\d .* · [A-Z]\d /.test(en)) { const t = en.split(' · ').map((x) => this.find(x, depth + 1)); if (t.every((x) => x != null)) return t.join(' · '); }   // Quartett: „F1 in the stock · F2 {s1}“
    if (/^[A-Z]\d (?:in the |not )/.test(en)) { const t = this.#pair(en, depth); if (t != null) return t; }
    const far = order.slice(2).find((a) => a.words.has(en)) || order.slice(2).find((a) => twin && a.words.has(twin));
    if (far) { const card = /^(?:\S+ of (?:clubs|spades|hearts|diamonds)|\d+ \p{Ll}+)$/iu.test(en); const own = (card || / .* /.test(en)) && depth < 9 ? this.#pattern(en, depth, order.slice(0, card ? 2 : 1), true) : null; const t = own && (card || own.weight > KNOWS + 6) ? own.text : word(far); if (t !== null) return t; }   // „only a pair“ passt auf „only {0}“ im eigenen Spiel
    if (depth > 9) return null;
    const lead = /^\s+|\s+$/.exec(en); if (lead && /^ \p{Ll}/u.test(en)) { const p = this.#pattern(en, depth, near.slice(0, 1), true); if (p && /^\s/.test(p.text)) return p.text; }   // „ without 1, game 2“
    if (lead) { const t = this.find(en.trim(), depth + 1); if (t != null) return en.replace(en.trim(), () => t); }
    const alone = /[.!?:]$/.test(en) && near.map((a) => a.patterns.get(`${en} {0}`)).find(Boolean); if (alone) return this.fill(alone.text, { 0: '' }).trim();
    return this.#pattern(en, depth, near, true)?.text ?? this.#ends(en, depth, order) ?? (/[.!?] +\S/.test(en) ? null : this.#stop(en, depth)) ?? this.#span(en, depth) ?? this.#list(en, depth) ?? this.#pieces(en, depth) ?? this.#bare(en, depth) ?? this.#pair(en, depth) ?? this.#turn(en, order) ?? this.#number(en)
      ?? (this.info.slash ? this.#pattern(en, depth, order.slice(2), true)?.text : null)
      ?? (depth < 3 && /\w$/.test(en) ? this.#pattern(`${en} `, depth, near, true)?.text.trimEnd() : null)   // „You take {0} {1}“, wenn hinten nichts mehr kommt
      ?? this.#pattern(en, depth, order.slice(2), true)?.text ?? this.#small(en, depth);   // Muster anderer Spiele passen oft nur zufällig, darum zuletzt
  }

  /** Taugt v als Wert? Nicht über ein Satzende, nicht mit offenem Ende, kein Artikel allein, kein halber Satz wie „{s1} declares three cards“ vor „ in a row“. */
  #fits(v, en, pos, weight) { return !(/^to (?:\{s\d\}|you)$/.test(v) || (!pos && weight < 12 && /\p{L}.*, \d+$/u.test(v)) || (v.startsWith('more ') && en.slice(0, pos).endsWith('or ')) || /^(?:and|or) | (?:and|or)$/.test(v) || (!pos && (weight < 12 || /^ cards? /.test(en.slice(v.length))) && /^(?:(?:\{s\d\}|You) \p{Ll}|Play \p{Lu})/u.test(v) && !/^(?:\{s\d\}|You) (?:and|or) /.test(v) && /^ \p{L}/u.test(en.slice(v.length))) || (/[^.!?][.!?] +\S/.test(v) && !(!pos && /[.!?]$/.test(v) && /^ \p{Lu}/u.test(en.slice(v.length))) && !(pos + v.length === en.length && /(?: shows|^You show)\. $/.test(en.slice(0, pos)))) || /[:;,]$|^(the|an)$/i.test(v) || v === 'a' || (v === 'A' && /^ (?!or |and |to |is )\p{Ll}/u.test(en.slice(pos + 1))) || (/\S: +\S/.test(v) && (pos || weight < 10) && !(pos + v.length === en.length && (en.slice(0, pos).endsWith('. ') || (weight > 2 && en.slice(0, pos).endsWith(': ')) || v.startsWith('with ')))) || (/^[^ ]+( [^ ]+){0,3}[!?]$/.test(v) && v.length < en.length) || (/[.!?]$/.test(v) && en.endsWith(v) && v.length < en.length)); }

  /** Zahlwörter, die eine Karte meinen: „six, three, two, ace“, „higher than a three“, „two of clubs“. Viele Sprachen sagen dazu anders als beim Zählen. */
  #rank(en) { const t = this.info.ranks?.[en.toLowerCase()]; return !t ? null : /^\p{Lu}/u.test(en) ? this.#cap(t) : t; }

  /** Zahlwort beim Zählen, auch wo es sonst eine Karte meint */
  #plain(en) { for (const a of this.#order()) if (a.words.has(en)) return a.words.get(en); const low = en.toLowerCase(); for (const a of this.#order()) if (a.words.has(low)) { const t = a.words.get(low); return this.#cap(t); } return null; }

  /** „Queen of Clubs“ mitten im Satz klein, auch in „Clubs ×1, Spades ×2“ */
  #inner(v, t) {
    if (!t || !this.info.cards || !CARDNAME.test(v) || /^(Ober|Unter|Under)/.test(t)) return t;
    const [x, y] = [v.split(/(, |; )/), t.split(/(, |; )/)]; return x.length === y.length && x.length > 1 ? y.map((z, i) => (CARDNAME.test(x[i]) && z ? this.#low(z) : z)).join('') : this.#low(t);
  }

  /** Passt das Muster so, dass jeder Wert bekannt ist? Probiert alle Stellen, an denen ein Wert enden kann. Über ein Satzende reicht keiner. */
  #fit({ en: pattern, text, weight }, en, depth, starts, own) {
    const counted = COUNTED.test(pattern); const card = this.info.slash && pattern === '{0} of {1}';   // „König von Herz, Ass von Pik“ sind zwei Karten
    const parts = pattern.split(HOLE); if (!en.startsWith(parts[0])) return null; const last = parts.length - 1; const values = {}; let tries = 0;
    const from = (i, pos) => {   // parts[i] ist die Nummer eines Platzhalters, parts[i + 1] der Text danach
      const after = parts[i + 1]; const ends = [];
      if (i + 1 === last) { if (en.endsWith(after) && en.length - after.length >= pos) ends.push(en.length - after.length); }
      else if (after) for (let at = en.indexOf(after, pos); at >= 0; at = en.indexOf(after, at + 1)) ends.push(at);
      else for (let at = pos; at <= en.length; at++) if (at === pos || at === en.length || /[\s,.;:!?]/.test(en[at])) ends.push(at);
      if (after === ' ') for (const e of ends.filter((x) => en.slice(pos, x).includes(' ') && this.#order().slice(0, 2).some((a) => a.words.has(en.slice(pos, x))))) ends.unshift(...ends.splice(ends.indexOf(e), 1));   // „Pair run 3“: erst „Pair run“
      if (!after) for (const e of ends.filter((x) => x > pos + 1 && x < en.length && /[:.!?]$/.test(en.slice(pos, x))).reverse()) ends.unshift(e + 1);   // „{0}{1}“ mit „Too low: “ vorn
      if (this.info.slash && !after && ends[0] === pos && ends.length > 1) ends.push(ends.shift());   // „{1}{2}“: leer erst zuletzt
      for (const end of ends) {
        // „5 cards“ und „Spades Wenz“ bleiben zusammen
        if (++tries > 80) return false; const v = en.slice(pos, end); if (v.includes(', ') && / (?:of|than) \{\d\}$/.test(pattern) && i + 1 === last) continue; if (after === ' ' && ((/^\d+$/.test(v) && /^ (?:cards?|points?|tricks?|coins?)(?: |$)/.test(en.slice(end)) && /takes? $/.test(parts[i - 1])) || (/^(?:clubs|spades|hearts|diamonds)$/i.test(v) && /^ \p{Lu}/u.test(en.slice(end))))) continue; if ((card && /[,;+=]| (?:and|or) /.test(v)) || !this.#fits(v, en, pos, weight) || (counted && !(own ? !/(^| )(no|a|last)$/i.test(v) && !/^(?:follow|play|lead|beat|call|draw)$/i.test(v) : NUMERIC.test(v)))) continue; let t = v ? (this.info.ranks && ((pattern.startsWith('{0} of {1}') && !pos) || (/(?:^|[\s(])(?:an?|one|the|(?:higher|lower|above|below)(?: than)?) $/i.test(en.slice(0, pos)) && !/^ (?!with|to|of|for|or|and|is|was|has|on)\p{Ll}/u.test(en.slice(end))) || /^ or (?:higher|lower)/.test(en.slice(end)) || /^ (?:saves|beats?) /.test(en.slice(end))) ? this.#rank(v) : this.info.ranks && RANKED.has(this.current) && this.#rank(v) && COUNTS.test(en.slice(end)) ? this.#plain(v) : null) ?? this.find(v, depth + 1) : ''; if (t == null) continue;
        if (!pos && !starts && /^\p{Lu}\p{Ll}/u.test(v)) t = this.find(v[0].toLowerCase() + v.slice(1), depth + 1) ?? t;   // stand am Satzanfang und rückt nach innen
        if (pos && !(/[.!?] $/.test(en.slice(0, pos)) && new RegExp(`[.!?¡¿] ?\\{(?:\\p{L}+:)?${parts[i]}\\}`, 'u').test(text))) t = this.#inner(v, t);   // „Queen of Clubs“ mitten im Satz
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
      if (this.info.range && (p.en === '{0} to {1}' || p.en === '{0}: {1} to {2}') && (RANGE.test(en) || (p.en === '{0} to {1}' && !/^\S+ to \S+$/.test(en)) || (p.en === '{0}: {1} to {2}' && !/: \d+ to \d+$/.test(en)))) continue;   // „8 to jack“ ist kein Punktestand, siehe #range
      if (this.info.one && /^one \{0\}$/i.test(p.en) && RANK.test(en.slice(4))) continue;
      const own = a === this.areas.get(this.current); const whole = p.weight + KNOWS + (own ? 2 : 0); let values = whole > (best?.weight ?? 0) ? this.#fit(p, en, depth, /^\{(?:\p{L}+:)?0\}/u.test(p.text), own) : null; if (values) { if (p.en === '{0} of {1}' && this.info.cards && BEFORE[en.split(' of ').at(-1).toLowerCase()] === 'suit') { values[1] = values[1].toLowerCase(); if (this.info.spell) values[0] = this.info.ranks[DIGIT[values[0]]] ?? values[0]; } const out = this.info.slash && /^\{0\} of \{1\}(?:\{2\})?$/.test(p.en) && /^\d+\/\d/.test(`${values[0]}/${values[1]}${values[2] ?? ''}`) ? `${values[0]}/${values[1]}${values[2] ?? ''}` : this.info.range && p.en === '{0} to {1}' && /^\d+$/.test(values[0]) && /^\d+$/.test(values[1]) ? `${values[0]}-${values[1]}` : this.fill(p.text, values); best = { en: p.en, weight: whole, text: /^\p{Lu}/u.test(en) && /^\p{Ll}/u.test(out) ? this.#cap(out) : out }; continue; }
      if (strict || p.weight < 3 || p.weight <= (best?.weight ?? 0)) continue; const m = (p.re ||= shape(p.en)).exec(en); if (!m) continue;
      values = {}; [...p.en.matchAll(HOLE)].forEach((x, i) => { values[x[1]] ??= (m[i + 1] ? this.find(m[i + 1], depth + 1) : '') ?? m[i + 1]; }); best = { weight: p.weight, text: this.fill(p.text, values) };
    }
    return best;
  }

  /** Anhängsel und Anfänge. Der Rest muss bekannt sein, sonst sind es zufällig dieselben Wörter. */
  #ends(en, depth, areas) {
    let best = null;
    for (const a of areas) for (const p of a.ends.values()) {
      if ((best && p.weight <= best.weight) || p.en.length >= en.length || !en.includes(p.chunk) || (p.weight < 6 && areas.indexOf(a) > 1)) continue;   // „ of {0} {1}“ aus einem anderen Spiel passt auf jede Karte
      const inner = p.en.split(HOLE).map((x, i) => (i % 2 ? '([\\s\\S]*?)' : esc(x))).join(''); p.re ||= new RegExp(p.tail ? `^([\\s\\S]+?)${inner}$` : `^${inner}([\\s\\S]+)$`, 'u');
      const m = p.re.exec(en); if (!m) continue; const rest = this.find(p.tail ? m[1] : m.at(-1), depth + 1); if (rest == null) continue;
      const values = {}; let known = true; [...p.en.matchAll(HOLE)].forEach((x, i) => { const v = m[i + (p.tail ? 2 : 1)]; const t = /[.!?] +\S/.test(v) ? null : v ? this.find(v, depth + 1) : ''; if (t == null) known = false; values[x[1]] ??= !t || x.index === 0 ? t : this.#inner(v, t); }); if (!known) continue;
      const text = this.fill(p.text, values); best = { weight: p.weight, text: p.tail ? rest + text : text + rest };
    }
    return best?.text ?? null;
  }

  /** „8 to jack“, „Cent to king“ (upto: bis zum König) */
  #span(en, depth) { if (this.info.range && /^\d+(?: to \d+){2,}$/.test(en)) return en.replaceAll(' to ', '-'); const m = this.info.range && RANGE.test(en) ? /^(\S+) to (\S+)$/.exec(en) : null; if (!m) return null; const [a, b] = m.slice(1).map((x) => this.#rank(x) ?? this.find(x, depth + 1)); const to = (!/^\d/.test(m[1]) && !RANK.test(m[1]) && this.info.upto) || this.info.range; return a == null || b == null ? null : this.fill(to, { 0: this.info.forms && !to.startsWith('{0}') ? this.#low(a) : a, 1: this.#low(b) }); }

  /** „ace, king and queen“ */
  #list(en, depth) {
    if (this.info.slash && / and .* and /.test(en) && !/[.!?:,]| or /.test(en)) { const done = en.split(' and ').map((x) => this.find(x, depth + 1)); return done.some((x) => x == null) ? null : new Intl.ListFormat(this.info.locale).format(done); }   // „{s0} and {s2} and {s4}“
    const m = /^(.+)(?<!,)(,? (and|or) )(.+?)$/.exec(en); const parts = m && !/[.!?:]/.test(en) && !(this.info.slash && / (?:and|or) /.test(m[1]) && en.includes(', ')) ? [...m[1].split(', '), m[4]] : !/[.!?:]/.test(en) && en.includes(', ') ? en.split(', ') : null; if (!parts || parts.length > 12) return null;
    const ranks = this.info.ranks && parts.every((x) => RANK.test(x)); const done = parts.map((x) => (ranks ? this.#rank(x) : null) ?? this.find(x, depth + 1)); if (done.some((x) => x == null)) return null; if (parts.every((x) => CARDNAME.test(x) || /^\d/.test(x))) parts.forEach((x, i) => { if (i) done[i] = this.#inner(x, done[i]); }); if (!m || parts.length !== m[1].split(', ').length + 1 || (this.info.slash && / (?:and|or) /.test(m[1]))) return done.join(this.lang === 'zh' ? (parts.every((x) => /^(?:\{s\d\}|\d+|[AKQJ]|clubs|spades|hearts|diamonds|\S+ of \S+)$/i.test(x) || RANK.test(x)) ? '、' : '，') : ', ');
    try { return new Intl.ListFormat(this.info.locale, { type: m[3] === 'or' ? 'disjunction' : 'conjunction' }).format(done).replace(/, (?=(?:और|या|এবং|বা) )/, ' '); } catch { return `${done.slice(0, -1).join(', ')} ${m[3]} ${done.at(-1)}`; }
  }

  /** Derselbe Satz ohne Punkt, Ausrufe- oder Fragezeichen */
  #stop(en, depth) { const z = /[.!?…,:;]+$/.exec(en)?.[0]; const t = z && z.length < en.length ? this.find(en.slice(0, -z.length), depth + 1) : null; return t == null ? null : this.#wrap('', t, z); }
  #wrap(a, t, z) { if (this.lang === 'zh') return a + t + z.replace(/[.,:;!?]/g, (c) => WIDE[c]); const mark = /^[!?]+$/.exec(z)?.[0]; if (this.lang === 'fr' && /^[!?:;]/.test(z)) return `${a}${t}\u00a0${z}`; return mark && this.lang === 'es' && !/[¡¿]/.test(a) ? `${a}${mark[0] === '!' ? '¡' : '¿'}${t}${mark}` : a + t + z; }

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
    if (/[.!?] .*[.!?] /.test(en)) for (const m of en.matchAll(/(?<=[.!?])(?<!\bno\.) +/g)) {   // „You have {0}. Card or stay?“ gehört zusammen
      const rest = en.slice(m.index + m[0].length); const p = /[.!?] /.test(rest) ? this.#pattern(rest, depth + 1, this.#order().slice(0, 2), true) : null; if (!p || !/[.!?] \S/.test(p.en)) continue;
      const head = this.#head(en.slice(0, m.index), depth + 1); if (head != null) return `${head} ${p.text}`;
    }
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
    const m = /^(\p{L}+) (.+)$/su.exec(en); const kind = m && BEFORE[m[1].toLowerCase()]; if (!kind) return null; const ranks = kind === 'suit' && m[2].split(', ').every((x) => RANK.test(x)); let b = (kind === 'suit' || m[1].toLowerCase() === 'one' ? this.#rank(m[2]) : null) ?? this.find(m[2], depth + 1); if (b && kind === 'suit' && this.info.slash && !ranks) b = this.#low(b); let a = kind === 'raise' ? (this.info.slash && this.find(m[1], depth + 1)) || m[1] : (kind === 'count' ? this.#plain(m[1]) : null) ?? this.find(m[1], depth + 1); const { forms = {}, two } = this.info;
    if (a != null && b != null) { const k = this.kind(b); const n = m[1].toLowerCase(); const x = n === 'one' ? (forms.un || forms.um || this.info.one)?.[k % 2]?.trim() : n === 'two' && two ? two[k % 2] : null; if (x) a = a[0] === a[0].toLocaleUpperCase(this.info.locale) ? this.#cap(x) : x; }
    return a == null || b == null ? null : `${a}${kind === 'suit' && !ranks && (this.info.slash || (/^\p{Lu}/u.test(m[2]) && !CARDNAME.test(m[2]))) ? (this.lang === 'zh' ? '' : ' ') : kind === 'suit' ? (this.lang === 'fr' ? '\u00a0: ' : ': ') : (kind === 'count' && this.info.count) || ' '}${b}`;
  }

  /** „The ace must go …“ steht im Wörterbuch hinter „Your turn: “ */
  #turn(en, order) { const long = `Your turn: ${en[0].toLowerCase()}${en.slice(1)}`; for (const a of order) { const t = a.words.get(long)?.replace(/^[^:：]+(?:: |：)/, ''); if (t && t !== a.words.get(long)) return this.#cap(t); } return null; }

  /** „S P O O“: So viel vom Wort SPOONS hat jemand schon. */
  #letters(en, order) {
    if (!/^[A-Z](?: [A-Z])*$/.test(en)) return null; const got = en.replaceAll(' ', ''); for (const a of order) for (const [w, t] of a.words) if (w.length > 2 && w.length < 12 && /^[A-Z]+$/.test(w) && w.startsWith(got) && /^(?:\p{Lu}|\p{Lo}[\p{M}\u200d]*)+$/u.test(t)) { const signs = this.#signs(t); return signs.slice(0, got === w ? signs.length : Math.max(signs.length > 1 ? 1 : 0, Math.min(signs.length - 1, Math.round((signs.length * got.length) / w.length)))).join(' '); }
    return null;
  }

  /** Einzelne Zeichen, in Hindi und Bengalisch samt ihren Vokalzeichen */
  #signs(t) { try { return [...new Intl.Segmenter(this.info.locale, { granularity: 'grapheme' }).segment(t)].map((x) => x.segment); } catch { return t.match(/\P{M}\p{M}*/gu) || [...t]; } }

  /** Zahlwörter jenseits der Zwölf als Ziffern: „Fifty-one“ → 51 */
  #number(en) { const m = /^(?:(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:-(one|two|three|four|five|six|seven|eight|nine))?|(thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen))$/i.exec(en); if (!m) return null; const at = (list, w) => list.split(' ').indexOf(w.toLowerCase()); return String(m[3] ? 13 + at('thirteen fourteen fifteen sixteen seventeen eighteen nineteen', m[3]) : 20 + 10 * at('twenty thirty forty fifty sixty seventy eighty ninety', m[1]) + (m[2] ? 1 + at('one two three four five six seven eight nine', m[2]) : 0)); }

  /** Satzanfang groß, im Wörterbuch klein */
  #small(en, depth) { const low = en[0].toLowerCase(); if (low === en[0]) return null; const t = this.find(low + en.slice(1), depth + 1); return !t ? t : this.#cap(t); }

  /** 0 männlich, 1 weiblich, 2 und 3 die Mehrzahl. Es zählt das erste bekannte Wort vor dem ersten „de“ oder „con“: bei „rey de corazones“ der König. */
  kind(text) { const words = String(text).toLowerCase().split(/ (?:de|du|des|del|d’|do|da|dos|das|di|con|com|avec|sin|sem|sans) /)[0].split(/[^\p{L}\p{M}]+/u); for (const w of this.info.headLast ? words.reverse() : words) if (this.kinds.has(w)) return this.kinds.get(w); return 0; }

  /** Welche Form von {#0:…} zur Zahl passt. Zahlwörter stehen in cases-Sprachen wie „tri“ im Wert. */
  #many(v) {
    const kinds = kindsOf(this.info.locale); const m = /(\d[\d.,]*)\D*$/.exec(String(v)); const word = this.info.numbers?.[v] ?? { jedan: 1, jedna: 1, jedno: 1, dva: 2, dve: 2, tri: 3, četiri: 4 }[String(v).toLowerCase()];
    const n = m ? Number(m[1].replace(/[.,]$/, '').replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.')) : word; return n === undefined || Number.isNaN(n) ? kinds.length - 1 : Math.max(0, kinds.indexOf(new Intl.PluralRules(this.info.locale).select(n)));
  }
  /** „dama pik“ im Akkusativ: „damu pik“. Gebeugt wird das erste bekannte Hauptwort und was als Beiwort davorsteht. */
  #decline(v, name) {
    const { cases, caseOf } = this.info; const at = caseOf.indexOf(name); const kept = (w, x) => (w[0] === w[0].toLowerCase() ? x : x[0].toUpperCase() + x.slice(1));
    return String(v).split(/(, | i | ili )/).map((part, i) => {
      if (i % 2) return part; const words = part.split(' '); const k = words.slice(0, 4).findIndex((w) => cases[w.toLowerCase()]); if (k < 0 || words.slice(0, k).some((w) => /\d|^(dva|dve|tri|četiri|pet|šest|sedam|osam|devet|deset)$/i.test(w))) return part;
      const noun = words[k].toLowerCase(); words[k] = kept(words[k], cases[noun][at]); const f = noun.endsWith('a'); const live = !f && cases[noun][1] !== noun;
      for (let j = 0; j < k; j++) words[j] = f ? words[j].replace(/a$/, { a: 'u', g: 'e', d: 'oj', i: 'om' }[name]) : words[j].replace(/i$/, { a: live ? 'og' : 'i', g: 'og', d: 'om', i: 'im' }[name]); return words.join(' ');
    }).join('');
  }

  fill(text, values) {
    return text.replace(COUNT, (all, n, list) => (values[n] === undefined ? all : (list.split('|')[this.#many(values[n])] ?? all).replaceAll('#', () => this.info.numbers?.[values[n]] ?? values[n]))).replace(FILL, (all, end, form, n) => {
      let v = values[n]; if (v === undefined) return all; if (end) return (this.info.ends?.[form] ?? this.info.end)?.[this.kind(v)] ?? ''; if (!form) return v;
      const { forms, bare = {}, has } = this.info; const name = form.toLowerCase(); if (this.info.caseOf?.includes(name)) { const x = this.info.decline ? this.info.decline(v, name) : this.#decline(v, name); return form === name ? x : this.#cap(x); } const f = forms?.[name]; if (!f) return v; let k = this.kind(v); const up = (x) => (form[0] === form[0].toUpperCase() ? this.#cap(x) : x);
      // Der Wert bringt schon einen Artikel mit: „la reina“ verliert ihn, „una pareja“ und „más que siete“ behalten ihn
      if (has?.keep.test(v)) return up((/^(?:fr|ca)$/.test(this.lang) && bare[name] === 'de ' && this.info.vowel.test(v) ? 'd’' : bare[name] || '') + v); const the = has?.drop.exec(v); if (the) { v = v.slice(the[0].length); const own = forms[Object.keys(forms)[0]].indexOf(the[0].toLowerCase()); if (own >= 0 && own < 4) k = own; }
      let art = f[k]; if (k < 2 && f[4] && this.info.vowel?.test(String(v))) art = typeof f[4] === 'string' ? f[4] : f[4]['mf'[k]] ?? art;
      if (f[5] && (this.info.hard.test(String(v)) || (k === 2 && this.info.vowel.test(String(v))))) art = f[5][['m', '', 'mp', ''][k]] ?? art;   // italienisch: lo scarto, gli assi
      const noun = art && /^\p{Lu}\p{Ll}+/u.exec(v)?.[0]; if (noun && !/^(?:Ober|Unter|Under)$/.test(noun) && this.kinds.has(noun.toLowerCase())) v = this.#low(v);   // „La reina“, nicht „La Reina“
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
      const all = this.info.cases ? (w) => this.info.cases[w.toLowerCase()] : this.info.decline ? (w) => { const own = this.info.decline(w, 'si'); const f = this.info.caseOf.slice(1); return [w, ...f.map((x) => this.info.decline(w, x)), ...f.slice(0, -1).map((x) => this.info.decline(`kupa ${own}`, x).slice(5))]; } : null;
      if (all && this.info.caseOf.length > 3) {   // jeder Fall für sich: „damu“ → „obera“
        for (const many of old[0] === old[1] ? [old[2].length > 1] : [true, false]) { const a = all(old[many ? 0 : 1]); const b = all(now[many ? 0 : 1]); if (a) text = text.replace(new RegExp(`(?<!\\p{L})(${[...new Set(a)].sort((x, y) => y.length - x.length).join('|')})(?![\\p{L}\\u0002])`, 'giu'), (w) => { const put = b?.[a.indexOf(w.toLowerCase())] ?? now[many ? 0 : 1]; return `${w[0] === w[0].toLowerCase() ? put : put[0].toUpperCase() + put.slice(1)}\u0002`; }); }
        continue;
      }
      for (const many of old[0] === old[1] ? [old[2].length > 1] : [true, false]) {
        const from = kindOf(old, many); const to = kindOf(now, many); const word = now[many ? 0 : 1]; const arts = Object.values(forms).filter((f) => f[from] !== f[to] || f[4]);
        const before = arts.length ? `(?:(${arts.flatMap((f) => [f[from], ...(from < 2 && typeof f[4] === 'string' ? [f[4]] : [])]).sort((a, b) => b.length - a.length).join('|')}))?` : '()';
        const old1 = old[many ? 0 : 1]; const edge = /^[A-Z]$/.test(old1) ? 'A-Za-z' : this.info.edge ?? '\\p{L}';   // „Q“ nur als einzelner Buchstabe
        text = text.replace(new RegExp(`${edge ? `(?<![${edge}])` : ''}${before}(${old1})(?![${edge}\\u0002])`, 'giu'), (all, art, w) => {
          let put = ''; if (art) { const f = arts.find((x) => x[from] === art.toLowerCase() || x[4] === art.toLowerCase()); put = f ? (to < 2 && f[4] && this.info.vowel?.test(word) ? (typeof f[4] === 'string' ? f[4] : to === 0 ? f[4].m : f[to]) : f[to]) : art; if (art[0] !== art[0].toLowerCase()) put = put[0].toUpperCase() + put.slice(1); }
          return put + (w[0] !== w[0].toLowerCase() ? word[0].toUpperCase() + word.slice(1) : word) + '\u0002';   // die Marke schützt vor doppeltem Tauschen
        });
      }
    }
    text = text.replaceAll('\u0002', ''); return this.info.edge === '' || this.lang === 'ca' ? this.#mend(text) : text;
  }

  /** Regeltext: Zeile für Zeile, die Zeichen für Überschriften und Aufzählungen bleiben. */
  rules(md) { return md.split('\n').map((x) => { const [mark, text] = line(x); return text ? mark + this.say(text) : x; }).join('\n'); }
}
