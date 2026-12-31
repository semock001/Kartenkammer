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
