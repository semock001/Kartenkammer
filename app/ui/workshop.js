/* Werkstatt: Kartensets, Münzen, Gegner und Spiele ansehen, importieren, auswählen. */
import { h, fill } from '../dom.js';
import { tr, tx } from '../i18n.js';
import { settings, setSetting } from '../store.js';
import * as packs from '../packs.js';
import { config } from '../config.js';
import { btn, sheet, chips, miniCard, toast, confirmSheet, levelMark } from './common.js';

const EXAMPLES = [['mein-mau-mau', tr('Spiel: Mau-Mau zum Umbauen', 'Game: Mau-Mau to modify')], ['kartenset-schlicht', tr('Kartenset', 'Card set')], ['muenzen-murmeln', tr('Münzset', 'Coin set')], ['ki-zocker', tr('Gegner mit eigenem Kopf', 'Opponent with its own brain')]];

export function openWorkshop(app, tab = 'cards') {
  const s = sheet(tr('Werkstatt', 'Workshop'), { wide: true }); const box = h('div.stack-v', { style: { gap: '16px' } }); let at = tab;
  const TABS = [['cards', tr('Karten', 'Cards')], ['coins', tr('Münzen', 'Coins')], ['ai', tr('Gegner', 'Opponents')], ['game', tr('Spiele', 'Games')], ['import', tr('Importieren', 'Import')], ['help', tr('Selbst bauen', 'Build your own')]];
  const foot = (p, ...more) => h('div.foot', ...more, p.imported && btn(tr('Entfernen', 'Remove'), async () => { if (await confirmSheet(tr('Paket entfernen?', 'Remove pack?'), tr(`„${tx(p.manifest.name)}“ wird von diesem Gerät gelöscht.`, `“${tx(p.manifest.name)}” will be deleted from this device.`), tr('Entfernen', 'Remove'))) { await packs.removePack(p.id); draw(); } }, 'muted small'));
  const by = (p) => h('small.note', `${p.manifest.author ? `${p.manifest.author}, ` : ''}${p.manifest.version}${p.imported ? `, ${tr('importiert', 'imported')}` : ''}`);
  /** Ohne eigene Wahl nimmt jedes Spiel sein übliches Blatt, Schafkopf zum Beispiel das deutsche. */
  const autoCards = () => { const on = !packs.pack(settings.cards); const use = btn(on ? tr('Ausgewählt', 'Selected') : tr('Benutzen', 'Use'), () => { setSetting('cards', ''); draw(); }, on ? 'gold small' : 'small'); return h(`div.pack${on ? '.on' : ''}`, h('div.demo', ['CJ', 'HQ'].map((f) => miniCard(f, packs.standardCards())), ['DK', 'SA'].map((f) => miniCard(f, packs.pack('deutsches-blatt') || packs.standardCards()))), h('b', tr('Passend zum Spiel', 'To suit the game')), h('small.note', tr('Schafkopf mit deutschem Blatt, alles andere mit dem Kammerblatt.', 'Schafkopf uses the German deck, everything else the Chamber deck.')), h('div.foot', use)); };
  const views = {
    cards: () => h('div.packs', autoCards(), packs.all('cards').map((p) => { const on = settings.cards === p.id; return h(`div.pack${on ? '.on' : ''}`, h('div.demo', ['CJ', 'HQ', 'DK', 'SA'].map((f) => miniCard(f, p)), miniCard(null, p)), h('b', tx(p.manifest.name)), by(p), foot(p, btn(on ? tr('Ausgewählt', 'Selected') : tr('Benutzen', 'Use'), () => { setSetting('cards', p.id); draw(); }, on ? 'gold small' : 'small'))); })),
    coins: () => h('div.packs', packs.all('coins').map((p) => { const on = packs.coinSet() === p; return h(`div.pack${on ? '.on' : ''}`, h('div.demo', p.manifest.coins.map((c) => h('img', { src: packs.fileUrl(p, c.image), alt: String(c.value) }))), h('b', tx(p.manifest.name)), by(p), foot(p, btn(on ? tr('Ausgewählt', 'Selected') : tr('Benutzen', 'Use'), () => { setSetting('coins', p.id); draw(); }, on ? 'gold small' : 'small'))); })),
    ai: () => packs.all('ai').map((p) => h('div.stack-v', h('div.row.between', h('h3.section-t', tx(p.manifest.name)), p.imported && foot(p)), h('div.opponents', packs.characters().filter((c) => c.pack === p.id).map((c) => h('div.opp', h('img.pix', { src: c.url, alt: '' }), h('b', tx(c.name)), levelMark(c.level), h('small', tx(c.about))))))),
    game: () => h('div.packs', packs.all('game').map((p) => h('div.pack', h('b', tx(p.manifest.name)), h('small', tx(p.manifest.summary)), by(p), foot(p)))),
    import: () => importView(),
    help: () => h('div.stack-v', { style: { gap: '14px' } }, h('p', tr('Spiele, Karten, Münzen und Gegner sind Pakete: ein Ordner mit einer Beschreibung und ein paar Dateien, verpackt als ZIP. Kartensets und Münzen brauchen nur Bilder, keinen Programmcode.', 'Games, cards, coins and opponents are packs: a folder with a description and a few files, zipped up. Card sets and coins need only images, no code.')),
      h('p', h('a', { href: `${config.source}/blob/main/docs/${settings.lang === 'de' ? 'PAKETFORMAT.md' : 'PACK-FORMAT.en.md'}`, target: '_blank', rel: 'noopener' }, tr('Anleitung zum Paketformat', 'Pack format guide')), tr(' beschreibt jedes Feld mit Beispiel.', ' describes every field with examples.')), h('h3.section-t', tr('Fertige Beispiele', 'Ready-made examples')), h('p.note', tr('Lade ein Beispiel herunter, ändere es und importiere es wieder. Oder importiere es direkt.', 'Download an example, change it and import it again. Or import it right away.')),
      h('div.packs', EXAMPLES.map(([id, label]) => h('div.pack', h('b', label), h('div.foot', btn(tr('Ausprobieren', 'Try it'), async (e) => { const b = e.currentTarget; b.disabled = true; await take(() => packs.importUrl(new URL(`examples/${id}.zip`, document.baseURI).href)); b.disabled = false; }, 'green small'), h('a.btn.small', { href: `examples/${id}.zip`, download: `${id}.zip` }, tr('Herunterladen', 'Download'))))))),
  };
  const take = async (fn) => {
    toast(tr('Paket wird geprüft …', 'Checking the pack …'));
    try { const p = await fn(); const where = { game: tr('Es steht jetzt im Regal.', 'It is on the shelf now.'), cards: tr('Du findest es unter Karten.', 'You will find it under Cards.'), coins: tr('Du findest es unter Münzen.', 'You will find it under Coins.'), ai: tr('Du kannst sie jetzt als Gegner wählen.', 'You can now choose them as opponents.') }[p.kind]; toast(`${tx(p.manifest.name)}: ${where}`); at = p.kind; if (p.kind === 'game') { s.close(); const { books } = await import('./shelf.js'); const { openBook } = await import('./book.js'); openBook(app, books().find((b) => b.id === p.id)); return; } draw(); } catch (e) { at = 'import'; draw(); box.prepend(h('div.problems', { role: 'alert' }, h('p', tr('Das Paket lässt sich noch nicht importieren:', 'The pack cannot be imported yet:')), h('ul', (e.list || [String(e.message)]).map((x) => h('li', x))))); }
  };
  const pick = (f) => take(async () => { if (f.size > 24 * 1024 * 1024) throw new packs.ImportError([tr('Das Paket ist größer als 24 MB.', 'The pack is larger than 24 MB.')]); return packs.importZip(await f.arrayBuffer()); });
  const importView = () => {
    const file = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true, onchange: () => { const f = file.files[0]; if (f) pick(f); } });
    const zone = h('div.drop', { ondragover: (e) => { e.preventDefault(); zone.classList.add('over'); }, ondragleave: () => zone.classList.remove('over'), ondrop: async (e) => { e.preventDefault(); zone.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) pick(f); } }, h('p', tr('ZIP-Datei hierher ziehen oder auswählen', 'Drop a ZIP file here or choose one')), btn(tr('Datei auswählen', 'Choose file'), () => file.click(), 'gold'), file);
    const url = h('input.input', { type: 'url', placeholder: 'https://github.com/…/paket.zip', 'aria-label': tr('Adresse des Pakets', 'Pack address') });
    return h('div.stack-v', { style: { gap: '16px' } }, zone, h('form.stack-v', { onsubmit: async (e) => { e.preventDefault(); if (url.value.trim()) await take(() => packs.importUrl(url.value.trim())); } }, h('span.note', tr('Oder von einer Adresse laden (ZIP oder paket.json)', 'Or load from an address (ZIP or paket.json)')), h('div.row', h('div.grow', url), h('button.btn', { type: 'submit' }, tr('Laden', 'Load')))), h('p.note', tr('Importierte Spiele und KIs laufen abgeschottet: ohne Netz und ohne Zugriff auf deine Daten. Sie bleiben nur auf diesem Gerät.', 'Imported games and AIs run in isolation: no network and no access to your data. They stay on this device only.')));
  };
  const tabs = h('div.chips'); const draw = () => { if (!s.el.isConnected) return; fill(tabs, ...chips(TABS.map(([value, label]) => ({ value, label })), at, (v) => { at = v; draw(); }).children); fill(box, views[at]()); };
  s.body.append(tabs, box); draw();
}
