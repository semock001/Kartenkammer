/* Übersetzungen zur Laufzeit: Muster, eingesetzte Karten, Artikel, Listen, Rückfall auf Englisch. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { LANGS, Translator, line, problem } from '../app/sprache.js';

const es = () => { const t = new Translator('es'); t.add('app', { king: 'rey', queen: 'reina', ace: 'as', hearts: 'corazones', spades: 'picas', '{0} of {1}': '{0} de {1}', '{0} point': '{0} punto', '{0} points': '{0} puntos', 'Pass': 'Paso', 'New game': 'Nueva partida', 'the last trick': 'la última baza' }); return t; };

test('Feste Sätze, Muster und verschachtelte Werte', () => {
  const t = es(); assert.equal(t.say('New game'), 'Nueva partida'); assert.equal(t.say('1 point'), '1 punto'); assert.equal(t.say('120 points'), '120 puntos'); assert.equal(t.say('king of hearts'), 'rey de corazones');
  t.add('skat', { 'Play the {0}': 'Juega {el:0}', '{0} beats {1}': '{El:0} gana {al:1}', '{0} is played': '{El:0} fue jugad{~o:0}', '{0}: {1}': '{0}: {1}', '{0} with {1}': '{0} con {1}', '{0} wins {1}': '{0} gana {1}' });
  assert.equal(t.say('Play the queen of spades'), 'Juega la reina de picas'); assert.equal(t.say('king of hearts beats queen of hearts'), 'El rey de corazones gana a la reina de corazones'); assert.equal(t.say('queen of spades is played'), 'La reina de picas fue jugada');
  assert.equal(t.say('{s1}: 12 points'), '{s1}: 12 puntos'); assert.equal(t.say('{s0} wins 1 point'), '{s0} gana 1 punto');
});

test('Das offene Spiel geht vor, eigene Übersetzungen ebenso', () => {
  const t = es(); t.add('bridge', { Contract: 'Contrato' }); t.add('tarot', { Contract: 'Apuesta' }); t.open('tarot'); assert.equal(t.say('Contract'), 'Apuesta'); t.open('bridge'); assert.equal(t.say('Contract'), 'Contrato');
  t.add('bridge', { Contract: 'Mi contrato' }); assert.equal(t.say('Contract'), 'Mi contrato'); t.remove('bridge', 'Contract'); assert.equal(t.say('Contract'), 'Apuesta');
});

test('Bringt ein Wert schon einen Artikel mit, steht er nicht doppelt da', () => {
  const t = es(); t.add('app', { 'the {0}': '{el:0}', 'a pair': 'una pareja', 'Beat {0}': 'Supera {al:0}', 'You found {0}': 'Has encontrado {el:0}', '{0} is gone': '{El:0} ya no está' });
  assert.equal(t.say('Beat the queen of hearts'), 'Supera a la reina de corazones'); assert.equal(t.say('Beat the king'), 'Supera al rey'); assert.equal(t.say('You found a pair'), 'Has encontrado una pareja'); assert.equal(t.say('Beat a pair'), 'Supera a una pareja'); assert.equal(t.say('the king is gone'), 'El rey ya no está');
});

test('Andere Kartenbilder: Farben und Bilder heißen anders, der Artikel zieht mit', () => {
  const t = es(); const swiss = { C: { en: 'Acorns' }, S: { en: 'Shields' }, H: { en: 'Roses' }, D: { en: 'Bells' }, J: { en: 'Under' }, Q: { en: 'Ober' } };
  assert.equal(t.deck('Juega la reina de picas', swiss), 'Juega el Ober de escudos'); assert.equal(t.deck('Reina de corazones', swiss), 'Ober de rosas'); assert.equal(t.deck('el valor de los tréboles', swiss), 'el valor de las bellotas'); assert.equal(t.deck('el rey', swiss), 'el rey');
  const fr = new Translator('fr'); assert.equal(fr.deck('Joue la dame de pique', swiss), 'Joue l’Ober d’écu'); assert.equal(fr.deck('les points du valet', { J: { en: 'Unter' } }), 'les points de l’Unter');
  const pt = new Translator('pt'); assert.equal(pt.deck('a dama de ouros', { Q: { en: 'Knight' }, D: { en: 'Coins' } }), 'o cavaleiro de ouros');
});

test('Listen, mehrere Sätze, Groß und Klein', () => {
  const t = es(); assert.equal(t.say('king, queen and ace'), 'rey, reina y as'); assert.equal(t.say('king or queen'), 'rey o reina'); assert.equal(t.say('King'), 'Rey'); assert.equal(t.say('The last trick'), 'La última baza'); assert.equal(t.say('Hm. New game'), 'Hm. Nueva partida'); assert.equal(t.say('New game!'), '¡Nueva partida!');
  assert.equal(t.say('Pass. New game'), 'Paso. Nueva partida'); assert.equal(t.say('Pass (12 points)'), 'Paso (12 puntos)');
});

test('Ohne Übersetzung bleibt es englisch, Zahlen und Namen bleiben, wie sie sind', () => {
  const t = es(); for (const x of ['Something unknown', '120', '{s0}', '+3', 'Anna of Bremen', '']) assert.equal(t.say(x), x); assert.equal(t.say(true), true); assert.equal(t.say(undefined), undefined);
});

test('Französisch: Apostroph vor Vokal, Einzahl und Mehrzahl', () => {
  const t = new Translator('fr'); t.add('app', { ace: 'as', king: 'roi', queen: 'dame', hearts: 'cœur', clubs: 'trèfle', '{0} of {1}': '{0} de {1}', 'Play the {0}': 'Joue {le:0}', 'without the {0}': 'sans {ce:0}', 'the points of the {0}': 'les points {du:0}', '{0} was played': '{Le:0} a été joué{~e:0}' });
  assert.equal(t.say('Play the ace of clubs'), 'Joue l’as de trèfle'); assert.equal(t.say('Play the queen of hearts'), 'Joue la dame de cœur'); assert.equal(t.say('without the ace of hearts'), 'sans cet as de cœur'); assert.equal(t.say('the points of the ace of hearts'), 'les points de l’as de cœur'); assert.equal(t.say('queen of hearts was played'), 'La dame de cœur a été jouée'); assert.equal(t.say('king of hearts was played'), 'Le roi de cœur a été joué');
});

test('Regeln: Zeichen für Überschriften und Listen bleiben stehen', () => {
  const t = es(); t.add('skat', { 'The goal': 'El objetivo', 'the **most cards**': 'las **más cartas**' }); assert.equal(t.rules('## The goal\n\n- the **most cards**\n1. New game\n'), '## El objetivo\n\n- las **más cartas**\n1. Nueva partida\n'); assert.deepEqual(line('- a - b'), ['- ', 'a - b']);
});

test('Fehler in Übersetzungen fallen auf', () => {
  assert.equal(problem('{0} points', '{0} puntos', 'es'), null); assert.equal(problem('Play the {0}', 'Juega {el:0}', 'es'), null); assert.equal(problem('{0} is played', '{El:0} fue jugad{~o:0}', 'es'), null);
  assert.equal(problem('{0} points', 'puntos', 'es').kind, 'missing'); assert.equal(problem('{0} points', '{1} puntos {0}', 'es').kind, 'odd'); assert.equal(problem('Play the {0}', 'Juega {le:0}', 'es').kind, 'odd'); assert.equal(problem('{s1} wins', 'gana', 'es').kind, 'missing'); assert.equal(problem('**a** b', '**a b', 'es').kind, 'odd'); assert.equal(problem('a', 'a {', 'es').kind, 'odd');
  for (const [code, l] of Object.entries(LANGS)) { assert.ok(l.name); assert.doesNotThrow(() => new Intl.NumberFormat(l.locale), code); for (const f of Object.values(l.forms || {})) assert.ok(f.length >= 4, code); }
});

const book = (lang, dict) => { const t = new Translator(lang); t.add('app', dict); return t; };

test('Serbisch: Zahlen, Fälle und Endungen', () => {
  const t = book('sr', { king: 'kralj', queen: 'dama', hearts: 'herc', spades: 'pik', kings: 'kraljevi', queens: 'dame', two: 'dva', five: 'pet', three: 'tri', '{0} of {1}': '{0} {1}', '{0} cards': '{0} {#0:karta|karte|karata}', 'Play the {0}': 'Odigraj {a:0}', '{0} beats {1}': '{0} tuče {a:1}', 'without {0}': 'bez {g:0}', '{0} is played': '{0} je odigran{~a:0}', 'the last card': 'poslednja karta', 'Take {0}': 'Uzmi {a:0}' });
  for (const [en, x] of [['21 cards', '21 karta'], ['3 cards', '3 karte'], ['12 cards', '12 karata'], ['105 cards', '105 karata'], ['Play the queen of spades', 'Odigraj damu pik'], ['king of hearts beats king of spades', 'kralj herc tuče kralja pik'], ['without queen of hearts and king of spades', 'bez dame herc i kralja pik'], ['queen of spades is played', 'dama pik je odigrana'], ['three kings', 'tri kralja'], ['two queens', 'dve dame'], ['five kings', 'pet kraljeva'], ['Take the last card', 'Uzmi poslednju kartu']]) assert.equal(t.say(en), x);
  assert.equal(t.deck('Odigraj damu pik', { Q: { en: 'Ober' }, S: { en: 'Leaves' } }), 'Odigraj obera list'); assert.equal(problem('{0} cards', '{0} {#0:karta|karte}', 'sr').kind, 'odd'); assert.equal(problem('{0} cards', '{0} {#0:karta|karte|karata}', 'sr'), null); assert.equal(problem('{0} x', '{a:0} x', 'sr'), null); assert.equal(problem('{0} x', '{a:0} x', 'hi').kind, 'odd');
});

test('Chinesisch: volle Satzzeichen, keine Leerzeichen, Zählwort', () => {
  const t = book('zh', { king: 'K', queen: 'Q', ace: 'A', kings: 'K', three: '三', hearts: '红桃', spades: '黑桃', '{0} of {1}': '{1}{0}', '{0} points': '{0}分', 'New game': '新游戏', Pass: '过', '{0} wins {1}': '{0}赢得{1}' });
  for (const [en, x] of [['king of hearts', '红桃K'], ['{s0}: 12 points', '{s0}：12分'], ['three kings', '三张K'], ['New game!', '新游戏！'], ['Pass. New game', '过。新游戏'], ['Pass (12 points)', '过（12分）'], ['king, queen and ace', 'K、Q和A'], ['1,000 points', '1,000分'], ['{s0} wins 12 points', '{s0}赢得12分']]) assert.equal(t.say(en), x);
  assert.equal(t.deck('打出黑桃Q，Anna', { Q: { en: 'Ober' }, S: { en: 'Leaves' } }), '打出叶子Ober，Anna');
});

test('Hindi und Bengalisch: Beugung vor Nachsilben, । am Ende', () => {
  const hi = book('hi', { king: 'बादशाह', queen: 'बेगम', ace: 'इक्का', hearts: 'पान', '{0} of {1}': '{1} {ka:0}', 'Beat {0}': '{0} को हराएँ', '{0} plays {1}': '{0} ने {1} खेल{~a:1}', 'New game': 'नया खेल', Pass: 'पास' });
  for (const [en, x] of [['king of hearts', 'पान का बादशाह'], ['queen of hearts', 'पान की बेगम'], ['Beat ace of hearts', 'पान के इक्के को हराएँ'], ['{s0} plays queen of hearts', '{s0} ने पान की बेगम खेली'], ['Pass. New game.', 'पास। नया खेल।']]) assert.equal(hi.say(en), x);
  assert.equal(hi.deck('पान की बेगम', { Q: { en: 'Ober' }, H: { en: 'Bells' } }), 'घंटी का ओबर');
  const bn = book('bn', { king: 'সাহেব', ace: 'টেক্কা', kings: 'সাহেব', three: 'তিন', hearts: 'হরতন', '{0} of {1}': '{1}ের {0}', 'value of {0}': '{0}ের মান', 'Give {0} to {1}': '{1}কে {0} দিন' });
  for (const [en, x] of [['king of hearts', 'হরতনের সাহেব'], ['value of ace', 'টেক্কার মান'], ['value of 7', '7-এর মান'], ['three kings', 'তিনটি সাহেব'], ['Give ace to {s0}', '{s0}-কে টেক্কা দিন']]) assert.equal(bn.say(en), x);
  assert.equal(bn.deck('হরতনের সাহেব', { H: { en: 'Bells' } }), 'ঘণ্টার সাহেব');
});

test('„{0} of {1}“ ist eine Karte oder ein Anteil', () => {
  const t = book('zh', { king: 'K', hearts: '红桃', '{0} of {1}': '{1}{0}', '{0} tricks': '{0}墩' }); assert.equal(t.say('3 of 10'), '3/10'); assert.equal(t.say('3 of 10 tricks'), '3/10墩'); assert.equal(t.say('7 of hearts'), '红桃7'); assert.equal(t.say('king of hearts'), '红桃K');
});

test('Zahlwort oder Karte: „two pots“, aber „six, three, two, ace“ und „higher than a three“', () => {
  const words = { two: '两', three: '三', six: '六', ace: 'A', threes: '3', 'with {0}': '凭{0}', 'from {0} pots': '来自{0}个底池', 'higher than {0}': '比{0}大', 'You lead. {0}': '你先出。{0}' };
  const t = book('zh', words); assert.equal(t.say('from two pots'), '来自两个底池'); assert.equal(t.say('with six, three, two, ace'), '凭6、3、2、A'); assert.equal(t.say('higher than three'), '比3大'); assert.equal(t.say('two threes'), '两张3');
  const sr = book('sr', { one: 'jedan', two: 'dva', seven: 'sedam', king: 'kralj', sevens: 'sedmice' }); assert.equal(sr.say('one seven'), 'jedna sedmica'); assert.equal(sr.say('one king'), 'jedan kralj'); assert.equal(sr.say('two sevens'), 'dve sedmice');
});

test('Bereich oder Spielstand: „8 to jack“, „8 to 4“, „3 to 1 to 2“', () => {
  const t = book('zh', { jack: 'J', '{0} to {1}': '{0}到{1}', '{0}: {1} to {2}': '{0}：{1}比{2}', Straight: '顺子', '{0} {1} to {2}': '{0}{1}到{2}', 'The round ends {0}': '本局结束，{0}' });
  for (const [en, x] of [['8 to jack', '8到J'], ['8 to 4', '8-4'], ['{s1}: 8 to 4', '{s1}：8比4'], ['{s1}: Straight 8 to jack', '{s1}：顺子8到J'], ['{s1}: Straight 3 to 8', '{s1}：顺子3到8'], ['The round ends 3 to 1 to 2', '本局结束，3-1-2']]) assert.equal(t.say(en), x, en);
  assert.equal(book('sr', { jack: 'žandar' }).say('8 to jack'), '8 do žandara');
});

test('Werte enden nicht mitten im Satz', () => {
  const t = book('es', { '{0} in a row': '{0} seguidas', 'three cards': 'tres cartas', '{0} declares {1}': '{0} anuncia {1}', 'three cards in a row': 'tres cartas seguidas', 'You take {0} {1}': 'Te llevas {0} {1}', 'with the {0}': 'con {el:0}', king: 'rey', 'You win {0}.': 'Ganas {0}.', ties: 'empates', 'You win ties. {0}': 'Los empates son tuyos. {0}', clubs: 'tréboles', spades: 'picas', hearts: 'corazones', jack: 'jota', 'Seen: {0}.': 'Vistas: {0}.' });
  for (const [en, x] of [['{s0} declares three cards in a row', '{s0} anuncia tres cartas seguidas'], ['You take 4 and 6 with the king', 'Te llevas 4 y 6 con el rey'], ['You win ties.', 'Los empates son tuyos.'], ['Seen: Clubs king; Spades jack; Hearts king.', 'Vistas: tréboles: rey; picas: jota; corazones: rey.']]) assert.equal(t.say(en), x, en);
});

test('Quartett: Figuren auch ohne Nummer, Buchstabenwörter in jeder Schrift', () => {
  const t = new Translator('hi'); t.add('app', { 'A1 Mottrich': 'A1 मोट्रिश', 'in the stock': 'बंद गड्डी में', 'got {0}?': '{0} है?' }); t.add('schlafmuetze', { SPOONS: 'चम्मच', 'now {0}': 'अब {0}' }); t.open('schlafmuetze');
  assert.equal(t.say('got Mottrich?'), 'मोट्रिश है?'); assert.equal(t.say('A1 in the stock · A2 {s1}'), 'A1 बंद गड्डी में · A2 {s1}'); assert.equal(t.say('S P O O N S'), 'च म्म च'); assert.equal(t.say('now S'), 'अब च');
});

test('Türkisch: Endungen nach dem letzten Vokal, Einzahl nach Zahlen, i und İ', () => {
  const t = book('tr', { king: 'papaz', queen: 'kız', ace: 'as', jack: 'vale', seven: 'yedi', sevens: 'yedililer', two: 'iki', hearts: 'kupa', spades: 'maça', '{0} of {1}': '{1} {si:0}', 'Play the {0}': '{i:0} oyna', '{0} beats {1}': '{0}, {i:1} geçer', 'higher than {0}': '{den:0} yüksek', 'with {0}': '{le:0}', interesting: 'ilginç', '{0} of the points': 'puanların {0}' });
  assert.equal(t.say('Play the king of hearts'), 'Kupa papazını oyna'); assert.equal(t.say('Queen of spades beats king of hearts'), 'Maça kızı, kupa papazını geçer'); assert.equal(t.say('Play the jack'), 'Valeyi oyna'); assert.equal(t.say('higher than 7'), '7’den yüksek'); assert.equal(t.say('higher than 40'), '40’tan yüksek'); assert.equal(t.say('with ace of hearts'), 'kupa asıyla');
  assert.equal(t.say('two sevens'), 'iki yedili'); assert.equal(t.say('Interesting'), 'İlginç'); assert.equal(t.say('8 to jack'), '8’den valeye'); assert.equal(t.say('Play the seven of spades'), 'Maça yedilisini oyna');
  assert.equal(t.deck('Maça kızını oyna', { Q: { en: 'Ober' }, S: { en: 'Leaves' } }), 'Yaprak oberini oyna');
});

test('Italienisch: lo und gli, l’ und un’', () => {
  const t = book('it', { king: 're', queen: 'regina', ace: 'asso', aces: 'assi', eight: 'otto', hearts: 'cuori', waste: 'scarto', '{0} of {1}': '{0} di {1}', 'Play the {0}': 'Gioca {il:0}', 'value of {0}': 'valore {del:0}', 'an {0}': '{un:0}', 'Discard {0}': '{Il:0} è scartat{~o:0}', '{0} cards': '{0} carte' });
  assert.equal(t.say('Play the king of hearts'), 'Gioca il re di cuori'); assert.equal(t.say('Play the ace of hearts'), 'Gioca l’asso di cuori'); assert.equal(t.say('Play the aces'), 'Gioca gli assi'); assert.equal(t.say('Play the waste'), 'Gioca lo scarto'); assert.equal(t.say('value of eight'), 'valore dell’otto');
  assert.equal(t.say('an queen'), 'una regina'); assert.equal(t.say('Discard queen of hearts'), 'La regina di cuori è scartata'); assert.equal(t.say('1 cards'), '1 carta'); assert.equal(t.deck('Gioca la regina di cuori', { Q: { en: 'Knight' }, H: { en: 'Cups' } }), 'Gioca il cavallo di coppe');
});

test('Arabisch: sechs Zahlformen, Artikel, Geschlecht und Satzzeichen', () => {
  const t = book('ar', { king: 'ملك', queen: 'ملكة', hearts: 'القلوب', three: '3', no: 'لا', '{0} of {1}': '{0} {1}', 'Play the {0}': 'العب {al:0}', 'points for {0}': 'نقاط {li:0}', '{0} wins': '{~y:0}فوز {al:0}', '{0} cards': '{#0:لا أوراق|ورقة واحدة|ورقتان|# أوراق|# ورقة|# ورقة}', 'Your turn': 'دورك' });
  assert.deepEqual(['0', '1', '2', '3', '11', '100', 'three', 'no'].map((n) => t.say(`${n} cards`)), ['لا أوراق', 'ورقة واحدة', 'ورقتان', '3 أوراق', '11 ورقة', '100 ورقة', '3 أوراق', 'لا أوراق']);
  assert.equal(t.say('Play the king of hearts'), 'العب ملك القلوب'); assert.equal(t.say('Play the king'), 'العب الملك'); assert.equal(t.say('points for queen'), 'نقاط للملكة'); assert.equal(t.say('points for queen of hearts'), 'نقاط لملكة القلوب'); assert.equal(t.say('king wins'), 'يفوز الملك'); assert.equal(t.say('queen wins'), 'تفوز الملكة'); assert.equal(t.say('Your turn?'), 'دورك؟');
  assert.equal(problem('{0} cards', '{#0:لا أوراق|ورقة واحدة|ورقتان|# أوراق|# ورقة|# ورقة}', 'ar'), null); assert.equal(LANGS.ar.dir, 'rtl');
});

test('Kartennamen und Zahlen, die der Übersetzer selbst zusammensetzt', () => {
  const tr = book('tr', { ace: 'as', king: 'papaz', spades: 'maça', hearts: 'kupa', five: 'beş', tens: 'onlular', four: 'dört', 'with {0}': '{le:0}', '{0} of {1}': '{1} {si:0}', '{0} claimed, only {1}': '{n:0} söylendi, yalnız {n:1}', '{0}: it fits!': '{0}: uydu!' });
  assert.equal(tr.say('7 of spades: it fits!'), 'Maça yedilisi: uydu!'); assert.equal(tr.say('with ace'), 'as ile'); assert.equal(tr.say('{s0} and {s1} and {s2}'), '{s0}, {s1} ve {s2}');
  const it = book('it', { eight: 'otto', king: 're', ace: 'asso', clubs: 'fiori', '{0} of {1}': '{0} di {1}', 'Take the {0}': 'Prendi {il:0}', 'above {0}': 'da battere: {0}' });
  assert.equal(it.say('Take the 8'), 'Prendi l’8'); assert.equal(it.say('Take the 11'), 'Prendi l’11'); assert.equal(it.say('Take the 10'), 'Prendi il 10'); assert.equal(it.say('above 10 to ace'), 'da battere: dal 10 all’asso');
  const ar = book('ar', { kings: 'ملوك', diamonds: 'الديناري', '{0} {1}': '{0} {1}', 'You have {0}': 'معك {0}', 'made of {0}': 'من {0}', triplets: 'ثلاثيات' });
  assert.equal(ar.say('You have 2 kings'), 'معك ملكان'); assert.equal(ar.say('You have 1 diamonds'), 'معك 1 ديناري'); assert.equal(ar.say('made of 2 triplets'), 'من ثلاثيتين'); assert.equal(ar.say('{s0} +3'), '\u200f\u2068{s0}\u2069 \u2066+3\u2069');
});

test('Große Zahlen behalten ihren Tausenderpunkt', () => {
  const t = book('pt', { '{0} of {1}': '{0} de {1}', '{0} points': '{0} pontos' }); assert.equal(t.say('100 of 2.000'), '100 de 2.000'); assert.equal(t.say('12.500 points'), '12.500 pontos'); assert.equal(t.say('1,250 points'), '1.250 pontos'); assert.equal(t.say('1.5 points'), '1,5 pontos');
});

test('Katalanisch: l’ und d’, dues, Partizipien', () => {
  const t = book('ca', { king: 'rei', queen: 'reina', ace: 'as', aces: 'asos', hearts: 'cors', two: 'dos', bet: 'aposta', jack: 'valet', '{0} of {1}': '{0} de {1}', 'Play the {0}': 'Juga {el:0}', 'value of {0}': 'valor {del:0}', 'a pair of {0}': 'una parella {de:0}', 'an {0}': '{un:0}', '{0} is played': '{El:0} està juga{~t:0}', '{0} cards': '{0} cartes', 'in the bet': 'en la aposta' });
  for (const [en, x] of [['Play the ace of hearts', 'Juga l’as de cors'], ['Play the queen of hearts', 'Juga la reina de cors'], ['value of ace', 'valor de l’as'], ['a pair of aces', 'una parella d’asos'], ['an queen', 'una reina'], ['Queen of hearts is played', 'La reina de cors està jugada'], ['two cards', 'dues cartes'], ['1 cards', '1 carta'], ['8 to jack', 'del 8 al valet'], ['in the bet', 'en l’aposta']]) assert.equal(t.say(en), x, en);
  assert.equal(t.deck('Juga l’as de diamants', { D: { en: 'Coins' } }), 'Juga l’as d’ors');
});
