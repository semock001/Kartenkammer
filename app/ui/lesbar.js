/* Gut lesbar: Schriftgröße und die Kartensets, die man leicht erkennt. In den Einstellungen und, solange noch nichts gespielt ist, auf der Startseite. */
import { h, fill } from '../dom.js';
import { tr, tx } from '../i18n.js';
import { settings, setSetting, TEXT_SIZES } from '../store.js';
import { play } from '../audio.js';
import * as packs from '../packs.js';
import { field, miniCard } from './common.js';

const sizeName = (i) => [tr('Normal', 'Normal'), tr('Groß', 'Large'), tr('Sehr groß', 'Extra large')][i];
/** Drei Knöpfe mit einem A in der Größe, die man damit bekommt. */
function sizeButtons(short) {
  const box = h(`div.sizes${short ? '.short' : ''}`, { role: 'group', 'aria-label': tr('Schriftgröße', 'Text size') });
  const draw = () => fill(box, TEXT_SIZES.map((z, i) => h('button.size', { type: 'button', 'aria-pressed': String(settings.text === i), 'aria-label': sizeName(i), onclick: () => { play('tap'); setSetting('text', i); draw(); box.children[i].focus({ preventScroll: true }); } }, h('b', { style: { fontSize: `${Math.round((short ? 20 : 26) * z ** 1.6)}px` }, 'aria-hidden': 'true' }, 'A'), !short && h('small', sizeName(i)))));
  draw(); return box;
}

/** Pixel, Glatt, Großdruck. Ein anderes gewähltes Set steht als viertes daneben. */
function cardButtons(short, more) {
  const faces = short ? ['HK'] : ['S9', 'HK']; const box = h(`div.decks${short ? '.short' : ''}`, { role: 'group', 'aria-label': tr('Kartenbild', 'Card design') });
  const draw = () => {
    const at = packs.familyOf(settings.cards); const list = [{ id: '', name: tr('Pixel', 'Pixel'), set: packs.standardCards() }, ...[['glatt', tr('Glatt', 'Smooth')], ['grossdruck', tr('Großdruck', 'Large print')]].map(([id, name]) => ({ id, name, set: packs.pack(packs.inLanguage(id)) })).filter((x) => x.set)];
    const own = packs.pack(settings.cards); if (own?.kind === 'cards' && !['kammerblatt', 'glatt', 'grossdruck'].includes(at)) list.push({ id: at, name: tx(own.manifest.name), set: own });
    fill(box, list.map((x, i) => h('button.deck', { type: 'button', 'aria-pressed': String(at === x.id || (!x.id && at === 'kammerblatt')), 'aria-label': x.name, onclick: () => { play('card'); setSetting('cards', x.id && packs.inLanguage(x.id)); draw(); box.children[i]?.focus({ preventScroll: true }); } }, h('span.fan', faces.map((f) => miniCard(f, x.set))), !short && h('small', x.name))), more);
  };
  draw(); return box;
}
export const sizeField = () => field(tr('Schriftgröße', 'Text size'), sizeButtons());
export const deckField = () => field(tr('Kartenbild', 'Card design'), cardButtons());
/** Schmale Leiste für den ersten Besuch: gleich lesbar einstellen, ohne ein Fenster zu öffnen. */
export const easyBar = () => h('section.easy', { 'aria-label': tr('Schrift und Karten', 'Text and cards') }, h('div', h('small', tr('Schrift', 'Text')), sizeButtons(true)), h('div', h('small', tr('Karten', 'Cards')), cardButtons(true)));
