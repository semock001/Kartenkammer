/* Begrüßung beim allerersten Besuch: Sprachwahl, vier Sätze zum Einstieg und ein Weg zum ersten Tutorial. Später unter Einstellungen wieder zu lesen. */
import { h } from '../dom.js';
import { tr, tx } from '../i18n.js';
import { read, write, settings, stats, saves } from '../store.js';
import * as packs from '../packs.js';
import { bridge } from '../nearby/bridge.js';
import { btn, sheet } from './common.js';
import { openPrivacy } from './rechtliches.js';
import { doneLessons, openLessons } from './lessons.js';
import { languageButton } from './sprachwahl.js';

const FIRST = 'mau-mau';   // kennt fast jeder, in fünf Minuten gelernt

/** Neu ist, wer noch keinen Namen hat und nie an einem Tisch saß. */
export const isNew = () => !read('willkommen', false) && !settings.name && !packs.all('game').some(({ id }) => stats.get(id).games || saves.get(id) || doneLessons(id).length);

export function openWelcome(app) {
  const pack = packs.game(FIRST); const book = pack && { id: FIRST, pack, name: pack.manifest.name };
  const s = sheet(tr('Willkommen in der Kartenkammer', 'Welcome to Kartenkammer'), { onclose: () => write('willkommen', true) });   // gesehen ist sie erst, wenn man sie schließt
  const point = (img, title, ...text) => h('li', h('img.pix', { src: `assets/props/${img}.png`, alt: '' }), h('div', h('b', title), h('p', ...text)));
  const again = async () => { s.close(); write('willkommen', false); if (!app.table) await app.home(); openWelcome(app); };   // nach dem Sprachwechsel dieselbe Begrüßung noch einmal
  s.body.append(h('div.row', languageButton(app, { after: again, named: true })), h('ul.welcome',
    point('fernrohr', tr('Such dir ein Buch aus', 'Pick a book'), tr('Jedes Buch im Regal ist ein Kartenspiel. Tipp darauf, wähl Gegner und Regeln, und los.', 'Every book on the shelf is a card game. Tap it, choose opponents and rules, and play.')),
    point('kerze', tr('Du kennst ein Spiel nicht?', 'New to a game?'), tr('Jedes hat ein Tutorial mit kurzen Übungen. Am Tisch zeigt dir die Spielhilfe, was erlaubt ist.', 'Each one has a tutorial with short exercises. At the table, game help shows you what is allowed.')),
    point('wuerfel', tr('Allein oder zusammen', 'Alone or together'), tr('Gegen den Computer geht es sofort. Unter „Online“ spielst du mit anderen, dafür genügt ein Name.', 'Play against the computer right away. Under “Online” you play with others, and all you need is a name.'), bridge.here && tr(' „Am selben Ort“ verbindet Handys über Bluetooth.', ' “Same room” connects phones over Bluetooth.')),
    point('schatztruhe', tr('Alles bleibt bei dir', 'It all stays with you'), tr('Kein Konto, keine Cookies, keine Werbung. Spielstände und Einstellungen liegen nur auf diesem Gerät. Was beim Online-Spiel dazukommt, steht unter ', 'No account, no cookies, no ads. Saved games and settings stay on this device only. What online play adds is explained under '), h('span.whole', h('button.link', { type: 'button', onclick: openPrivacy }, tr('Datenschutz', 'Privacy')), '.'))));
  s.footer(book && btn(tr(`${tx(book.name)} lernen`, `Learn ${tx(book.name)}`), () => { s.close(); openLessons(app, book); }, 'green'), btn(tr('Los geht’s', 'Let’s go'), () => s.close(), 'gold'));
  s.foot.lastElementChild.focus({ preventScroll: true });
}
