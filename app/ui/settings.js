/* Einstellungen, Profil und Angaben zur App. */
import { h, fill, markdown } from '../dom.js';
import { tr, tx, countries } from '../i18n.js';
import { settings, setSetting, wipe } from '../store.js';
import * as packs from '../packs.js';
import { play, unlock, SOUND_LIST } from '../audio.js';
import { config, APP_VERSION } from '../config.js';
import { REWARDS, isOpen } from '../erfolge.js';
import { bridge } from '../nearby/bridge.js';
import { sizeField, deckField } from './lesbar.js';
import { btn, sheet, chips, field, helpField, paceField, toggle, toast, confirmSheet, errorText } from './common.js';

export function profileForm({ country = true } = {}) {
  const name = h('input.input', { value: settings.name, maxlength: '20', placeholder: tr('Dein Name', 'Your name'), 'aria-label': tr('Name', 'Name'), autocomplete: 'nickname', oninput: (e) => setSetting('name', e.target.value.trim()) });
  const avatars = h('div.avatars', [...packs.AVATARS, ...packs.EXTRA_AVATARS].map((a) => (!isOpen('avatar', a) ? h('span.locked', { title: tr('Schaltest du mit Erfolgen frei', 'Unlocked with achievements') }, h('img.pix', { src: packs.avatarUrl(a), alt: '' }), h('small', tr(`ab ${REWARDS.find((r) => r.id === a).at} Siegeln`, `${REWARDS.find((r) => r.id === a).at} seals`))) : h('button', { type: 'button', 'aria-pressed': String(a === settings.avatar), 'aria-label': `Avatar ${a}`, onclick: (e) => { play('tap'); for (const x of avatars.querySelectorAll('button')) x.setAttribute('aria-pressed', 'false'); e.currentTarget.setAttribute('aria-pressed', 'true'); setSetting('avatar', a); } }, h('img.pix', { src: packs.avatarUrl(a), alt: '' })))));
  const land = h('select.select', { 'aria-label': tr('Land', 'Country'), onchange: (e) => setSetting('country', e.target.value || null) }, h('option', { value: '' }, tr('Kein Land angeben', 'Do not show a country')), countries().map((c) => h('option', { value: c.code, selected: c.code === settings.country }, c.name)));
  return h('div.stack-v', { style: { gap: '16px' } }, field(tr('Name', 'Name'), name), field('Avatar', avatars), country && field(tr('Land für die Bestenliste', 'Country for the high scores'), land));
}
export function openProfile(app) {
  const s = sheet(tr('Dein Profil', 'Your profile'), { onclose: async () => { if (app.backend.state === 'online' && settings.name) { try { await app.backend.setProfile({ name: settings.name, country: settings.country, avatar: settings.avatar }); } catch (e) { toast(errorText(e), true); } } } });
  s.body.append(profileForm()); s.footer(btn(tr('Fertig', 'Done'), () => s.close(), 'gold'));
}

export function openSettings(app) {
  const s = sheet(tr('Einstellungen', 'Settings')); const head = (t) => h('h3.section-t', t);
  const draw = () => {
    const set = (k) => (v) => { setSetting(k, v); };
    fill(s.body, field(tr('Sprache', 'Language'), chips([{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }], settings.lang, async (v) => { setSetting('lang', v); if (settings.cards) setSetting('cards', packs.inLanguage(settings.cards)); s.close(); if (!app.table) await app.home(); openSettings(app); })),
      sizeField(), deckField(), h('div', btn(tr('Alle Kartensets, Tischtücher und Münzen', 'All card sets, tablecloths and coins'), async () => { const { openWorkshop } = await import('./workshop.js'); s.close(); openWorkshop(app, 'cards'); }, 'small')),
      head(tr('Spielen', 'Playing')),
      field(tr('Karte spielen mit', 'Play a card with'), chips([{ value: 'one', label: tr('einmal tippen', 'one tap') }, { value: 'two', label: tr('zweimal tippen', 'two taps') }], settings.tap, set('tap'))), h('p.note', tr('Karten lassen sich auch immer auf den Tisch ziehen. Bei Patiencen geht eine angetippte Karte mit aktiver Spielhilfe sofort an den besten Platz, weil du jeden Zug zurücknehmen kannst. Nur bei Pyramide tippst du erst eine Karte an und dann ihren Partner. Das Ziel bestimmst du selbst, wenn du die Karte ziehst.', 'You can always drag cards onto the table as well. In solitaire games with active game help a tapped card goes to the best place at once, because you can undo every move. Only in Pyramid you tap one card and then its partner. To choose the target yourself, drag the card.')),
      helpField(settings.help, set('help')), paceField(settings.pace, set('pace')),
      toggle(tr('Einsteigerhilfe', 'Beginner help'), settings.hints, set('hints'), tr('Kurze Erklärungen am Tisch, wenn du dran bist. Nur mit aktiver Spielhilfe', 'Short explanations at the table when it is your turn. Only with active game help')),
      head(tr('Bild und Ton', 'Picture and sound')),
      field(tr('Lautstärke', 'Volume'), h('input.range', { type: 'range', min: '0', max: '1', step: '0.1', value: String(settings.sound), 'aria-label': tr('Lautstärke', 'Volume'), oninput: (e) => { unlock(); setSetting('sound', Number(e.target.value)); play('trick'); } })), h('div.row', btn(tr('Töne anhören', 'Listen to the sounds'), openSounds)),
      toggle(tr('Röhrenmonitor', 'CRT screen'), settings.crt, set('crt'), tr('Feine Bildzeilen über allem', 'Fine scan lines over everything')), toggle(tr('Bewegung', 'Motion'), settings.motion, set('motion'), tr('Ausschalten für ein ruhiges Bild', 'Turn off for a calm picture')),
      head('Online'), field(tr('Spielserver', 'Game server'), h('input.input', { value: settings.server, placeholder: config.server === 'auto' ? tr('automatisch', 'automatic') : config.server || tr('keiner', 'none'), 'aria-label': tr('Adresse des Spielservers', 'Game server address'), inputmode: 'url', autocapitalize: 'off', onchange: (e) => { const v = e.target.value.trim(); if (v && !/^wss?:\/\/.+/.test(v)) { toast(tr('Die Adresse beginnt mit wss:// oder ws://', 'The address starts with wss:// or ws://'), true); return; } setSetting('server', v); app.online.close(); app.online.state = 'off'; } })), h('p.note', tr('Nur nötig, wenn du einen eigenen Server betreibst.', 'Only needed if you run your own server.')),
      h('div.stack-v', settings.online && btn(tr('Online-Profil löschen', 'Delete online profile'), async () => { if (!await confirmSheet(tr('Online-Profil löschen?', 'Delete online profile?'), tr('Dein Name und alle Einträge in den Bestenlisten werden vom Server gelöscht. Das lässt sich nicht rückgängig machen.', 'Your name and all high score entries are deleted from the server. This cannot be undone.'), tr('Löschen', 'Delete'))) return; try { await app.online.connect(); await app.online.forget(); setSetting('online', false); toast(tr('Dein Online-Profil ist gelöscht.', 'Your online profile has been deleted.')); draw(); } catch (e) { toast(errorText(e), true); } }, 'muted'),
        btn(tr('Alles auf diesem Gerät zurücksetzen', 'Reset everything on this device'), async () => { if (await confirmSheet(tr('Alles zurücksetzen?', 'Reset everything?'), tr('Einstellungen, Statistik und angefangene Partien auf diesem Gerät gehen verloren, ebenso dein Online-Profil. Importierte Pakete bleiben.', 'Settings, statistics and unfinished games on this device are lost, and so is your online profile. Imported packs stay.'), tr('Zurücksetzen', 'Reset'))) { let kept = false; if (settings.online) { try { await app.online.connect(); await app.online.forget(); } catch { kept = true; } } if (kept && !await confirmSheet(tr('Server nicht erreichbar', 'Server not reachable'), tr('Dein Online-Profil konnte ich gerade nicht löschen. Wenn du jetzt zurücksetzt, bleibt es auf dem Server. Verbinde dich später noch einmal, dann kannst du es in den Einstellungen löschen.', 'Your online profile could not be deleted right now. If you reset now, it stays on the server. Connect again later to delete it in the settings.'), tr('Trotzdem zurücksetzen', 'Reset anyway'))) return; wipe(kept); location.reload(); } }, 'muted')));
  };
  draw();
}

/** Alle Töne zum Durchhören, damit man sie am Tisch wiedererkennt. */
const SOUND_NAMES = {
  knock: { de: 'Klopfen', en: 'Knock' }, slide: { de: 'Schieben', en: 'Slide' }, pass: { de: 'Passen', en: 'Pass' }, bid: { de: 'Reizen', en: 'Bid' }, announce: { de: 'Ansage', en: 'Announcement' }, double: { de: 'Kontra', en: 'Double' }, redouble: { de: 'Re', en: 'Redouble' }, pair: { de: 'Paar, 20 und 40', en: 'Pair, 20 and 40' }, close: { de: 'Zudrehen', en: 'Close' }, swap: { de: 'Tauschen', en: 'Swap' }, last: { de: 'Letzte Karte, Mau', en: 'Last card, Mau' }, done: { de: 'Fertig', en: 'Finished' }, fire: { de: 'Feuer', en: 'Fire' }, lie: { de: 'Gelogen', en: 'A lie' }, truth: { de: 'Stimmt', en: 'All true' }, bust: { de: 'Überkauft', en: 'Bust' }, stake: { de: 'Einsatz', en: 'Stake' }, peg: { de: 'Stift stecken', en: 'Move a peg' },
  card: { de: 'Karte legen', en: 'Play a card' }, draw: { de: 'Karte ziehen', en: 'Draw a card' }, take: { de: 'Stapel nehmen', en: 'Take the pile' }, meld: { de: 'Auslegen', en: 'Lay down' }, home: { de: 'Auf die Ablage', en: 'Onto its pile' }, sweep: { de: 'Abräumen', en: 'Clear the pile' }, undo: { de: 'Zurück', en: 'Undo' }, deal: { de: 'Geben', en: 'Deal' }, flip: { de: 'Aufdecken', en: 'Turn up' },
  trick: { de: 'Stich', en: 'Trick' }, big: { de: 'Fetter Stich', en: 'Big trick' }, bonus: { de: 'Extrapunkte', en: 'Bonus' }, turn: { de: 'Du bist dran', en: 'Your turn' }, coin: { de: 'Münzen', en: 'Coins' }, win: { de: 'Gewonnen', en: 'Won' }, lose: { de: 'Verloren', en: 'Lost' }, fail: { de: 'Fehlgriff', en: 'Mistake' }, foul: { de: 'Foul', en: 'Foul' },
};
export function openSounds() {
  const s = sheet(tr('Töne', 'Sounds')); if (!settings.sound) s.body.append(h('p.note', tr('Der Ton ist aus. Stell zuerst die Lautstärke höher.', 'Sound is off. Turn up the volume first.')));
  s.body.append(h('div.chips', SOUND_LIST.map((name) => h('button.chip.notch', { type: 'button', onclick: () => { unlock(); play(name); } }, tx(SOUND_NAMES[name]) || name))));
}

async function openDoc(file, title) {
  const s = sheet(title, { wide: true }); const box = h('div.blurb', { style: { overflow: 'visible', fontFamily: 'var(--book)', padding: '18px 20px', background: 'var(--paper)', color: '#33211c' } }); s.body.append(box);
  try { const r = await fetch(file); if (!r.ok) throw new Error(file); const text = new TextDecoder('utf-8').decode(await r.arrayBuffer()); fill(box, markdown(text.replace(/^# .*$/m, '').replace(/^> ?/gm, '').replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2').replace(/`/g, ''))); } catch { fill(box, h('p', tr('Dieser Text lässt sich gerade nicht laden.', 'This text cannot be loaded right now.'))); }
}
export function openAbout() {
  const doc = (file, title) => h('button', { type: 'button', style: { color: 'var(--brass)', textDecoration: 'underline', textAlign: 'left', minHeight: '32px' }, onclick: () => openDoc(file, title) }, title);
  const s = sheet(tr('Über die Kartenkammer', 'About Kartenkammer')); const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  s.body.append(h('p', tr('Eine freie Sammlung klassischer Kartenspiele. Gespielt wird um Spielgeld ohne Wert, es gibt keine Werbung und keine Käufe.', 'A free collection of classic card games. You play for worthless play money, with no ads and no purchases.')), h('p', `Version ${bridge.info?.version || APP_VERSION}`),
    h('div.stack-v', config.imprint ? link(config.imprint, 'Impressum') : doc('docs/IMPRESSUM.md', 'Impressum'), config.privacy ? link(config.privacy, tr('Datenschutz', 'Privacy')) : doc('docs/DATENSCHUTZ.md', tr('Datenschutz', 'Privacy')), link(config.source, tr('Quelltext (AGPL-3.0)', 'Source code (AGPL-3.0)')), link('assets/fonts/LICENSE-Jersey.txt', tr('Schrift Jersey (OFL)', 'Jersey font (OFL)')), link('assets/fonts/LICENSE-Grenze.txt', tr('Schrift Grenze (OFL)', 'Grenze font (OFL)'))));
}
