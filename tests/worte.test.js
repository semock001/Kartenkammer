import test from 'node:test';
import assert from 'node:assert/strict';
import { masculine } from '../app/words.js';

test('Im deutschen Blatt ist die Dame ein Mann: Artikel und Endungen passen sich an', () => {
  const pairs = { 'Die Dame sticht.': 'Der Dame sticht.', 'Leg die Pik-Dame.': 'Leg den Pik-Dame.', 'Eine Dame': 'Ein Dame', 'Das ist eine Dame': 'Das ist ein Dame', 'Hast du eine Dame?': 'Hast du einen Dame?', 'Keine Dame mehr': 'Kein Dame mehr', 'mit deiner Dame': 'mit deinem Dame', 'wenn die Dame fällt': 'wenn der Dame fällt', 'Bube, Dame, König': 'Bube, Dame, König', 'die Damen': 'die Damen' };
  for (const [from, to] of Object.entries(pairs)) assert.equal(masculine(from), to);
  assert.equal(masculine('Bei Damen und Buben zählt die Farbe'), 'Bei \u0003 und \u0004 zählt die Farbe'); assert.equal(masculine('mit zwei Buben'), 'mit zwei \u0004'); assert.equal(masculine('mit dem Buben'), 'mit dem Buben'); assert.equal(masculine('leg den Buben'), 'leg den Buben');
  assert.equal(masculine('mit den Damen'), 'mit den \u0003', 'Platzhalter für „Obern“');
});
