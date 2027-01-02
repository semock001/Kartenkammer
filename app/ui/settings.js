/* Einstellungen, Profil und Angaben zur App. */
import { h, fill } from '../dom.js';
import { tr, tx, countries, languages, changeLanguage, locale } from '../i18n.js';
import { settings, setSetting, wipe, write } from '../store.js';
import { resolveServer, standardServer } from '../net/backend.js';
import { operator } from '../betreiber.js';
import { openContact, openImprint, openPrivacy } from './rechtliches.js';
import { ask, findServer, shown, PORT } from '../net/adresse.js';
import * as packs from '../packs.js';
import { play, unlock, SOUND_LIST } from '../audio.js';
import { config, isOlder, APP_DATE, APP_VERSION } from '../config.js';
import { STAND } from '../stand.js';
import { REWARDS, isOpen } from '../erfolge.js';
import { bridge } from '../nearby/bridge.js';
import { sizeField, deckField } from './lesbar.js';
import { btn, sheet, chips, field, helpField, paceField, toggle, toast, confirmSheet, errorText } from './common.js';

export function profileForm({ country = true } = {}) {
  const name = h('input.input', { value: settings.name, maxlength: '20', placeholder: tr('Dein Name', 'Your name'), 'aria-label': tr('Name', 'Name'), autocomplete: 'nickname', oninput: (e) => setSetting('name', e.target.value.trim()) });
  const avatars = h('div.avatars', [...packs.AVATARS, ...packs.EXTRA_AVATARS].map((a) => (!isOpen('avatar', a) ? h('span.locked', { title: tr('Schaltest du mit Erfolgen frei', 'Unlocked with achievements') }, h('img.pix', { src: packs.avatarUrl(a), alt: '' }), h('small', tr(`ab ${REWARDS.find((r) => r.id === a).at} Siegeln`, `${REWARDS.find((r) => r.id === a).at} seals`))) : h('button', { type: 'button', 'aria-pressed': String(a === settings.avatar), 'aria-label': `Avatar ${a}`, onclick: (e) => { play('tap'); for (const x of avatars.querySelectorAll('button')) x.setAttribute('aria-pressed', 'false'); e.currentTarget.setAttribute('aria-pressed', 'true'); setSetting('avatar', a); } }, h('img.pix', { src: packs.avatarUrl(a), alt: '' })))));
  const land = h('select.select', { 'aria-label': tr('Land', 'Country'), onchange: (e) => setSetting('country', e.target.value || null) }, h('option', { value: '' }, tr('Kein Land angeben', 'Do not show a country')), countries().map((c) => h('option', { value: c.code, selected: c.code === settings.country }, c.name)));
  return h('div.stack-v', { style: { gap: '16px' } }, field(tr('Name', 'Name'), name), field(tr('Avatar', 'Avatar'), avatars), country && field(tr('Land für die Bestenliste', 'Country for the high scores'), land));
}
export function openProfile(app) {
  const s = sheet(tr('Dein Profil', 'Your profile'), { onclose: async () => { if (app.backend.state === 'online' && settings.name) { try { await app.backend.setProfile({ name: settings.name, country: settings.country, avatar: settings.avatar }); } catch (e) { toast(errorText(e), true); } } } });
  s.body.append(profileForm()); s.footer(btn(tr('Fertig', 'Done'), () => s.close(), 'gold'));
}

/** Standard oder eigener Server. Beim eigenen genügt der Name, https:// und Port ergänzt die Suche. */
function serverField(app) {
  const box = h('div.stack-v', { style: { gap: '10px', marginTop: '6px' } }); let own = !!settings.server; const about = h('div.stack-v'); let asked = 0;
  /** Welche Fassung läuft dort? Ist sie älter als die App, steht das dabei. */
  const tellVersion = async () => {
    const mine = ++asked; fill(about); const url = await resolveServer().catch(() => ''); const v = url && (await ask(url))?.version; if (mine !== asked || !v) return;
    fill(about, h('p.note', tr(`Serverversion ${v}`, `Server version ${v}`)), isOlder(v, APP_VERSION) && h('p.note', tr(`Deine App ist schon bei Version ${APP_VERSION}. Was danach neu dazukam, fehlt auf diesem Server vielleicht noch.`, `Your app is already at version ${APP_VERSION}. Things added since then may still be missing on this server.`)));
  };
  const use = (url) => {
    if (url === settings.server) return true;
    if (app.online.lobby) { toast(tr('Verlass zuerst deinen Tisch.', 'Leave your table first.'), true); return false; }
    setSetting('server', url); app.online.close(); write('seat', undefined); write('turniere', []); return true;
  };
  const pick = chips([{ value: false, label: tr('Standard', 'Default') }, { value: true, label: tr('Eigener', 'My own') }], own, (v) => { if (!v && !use('')) { draw(); return; } own = v; draw(); if (v) box.querySelector('input').focus(); }, tr('Spielserver', 'Game server'));
  const draw = () => {
    tellVersion();
    for (const [i, c] of [...pick.children].entries()) c.setAttribute('aria-pressed', String(own === !!i));
    if (!own) {
      const note = h('p.note', ' '); fill(box, note);
      standardServer().then((url) => { note.textContent = url ? tr(`Du spielst auf ${shown(url).replace(/^https:\/\//, '')}.`, `You play on ${shown(url).replace(/^https:\/\//, '')}.`) : tr('Unter dieser Adresse gibt es keinen Spielserver. Trag einen eigenen ein, um online zu spielen.', 'There is no game server at this address. Enter your own to play online.'); });
      return;
    }
    let run = 0;
    const input = h('input.input', { value: settings.server ? shown(settings.server) : '', placeholder: 'karten.example.de', 'aria-label': tr('Adresse deines Spielservers', 'Address of your game server'), type: 'text', inputmode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'go', oninput: () => { run++; go.disabled = false; tell(); }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } } });
    const says = h('div.stack-v', { role: 'status', 'aria-live': 'polite' }); const tell = (...what) => { fill(says, ...(what.length ? what : [hint()])); if (what.length) says.scrollIntoView({ block: 'nearest' }); };
    const hint = () => h('p.note', tr(`Name oder IP-Adresse genügt. Fehlen https:// oder der Port, ergänzt die App sie. Üblich ist ${PORT}.`, `A name or IP address is enough. If https:// or the port is missing, the app adds it. The usual port is ${PORT}.`));
    const keep = (url, info) => {
      if (!use(url)) return; input.value = shown(url);
      tellVersion(); tell(h('p.note', info ? tr(`Gefunden. Du spielst jetzt auf ${shown(url)}.`, `Found. You now play on ${shown(url)}.`) : tr(`Gespeichert: ${shown(url)}`, `Saved: ${shown(url)}`)));
    };
    const search = async () => {
      if (go.disabled) return; const mine = ++run; go.disabled = true; tell(h('p.note', tr('Suche den Server …', 'Looking for the server …')));
      const r = await findServer(input.value); if (mine !== run) return; go.disabled = false;
      if (r.url) { keep(r.url, r.info); return; }
      const why = { address: tr('Das ist keine gültige Adresse. Beispiele: karten.example.de oder 192.168.1.20:8787', 'That is not a valid address. Examples: karten.example.de or 192.168.1.20:8787'),
        insecure: tr('Von hier aus geht es nur mit https.', 'From here it only works with https.'),
        cert: tr('Der Server ist da, sein Zertifikat gilt aber nicht für diese Adresse. Nimm den Namen, für den es ausgestellt ist, statt der IP.', 'The server is there, but its certificate is not valid for this address. Use the name it was issued for instead of the IP.'),
        silent: tr('Dort antwortet kein Spielserver. Stimmt die Adresse, und läuft er gerade?', 'No game server answers there. Is the address right, and is it running?') }[r.error];
      tell(h('p.note.warn', { role: 'alert' }, why), r.plain && h('p.note', tr('Hat er kein Zertifikat, öffne ihn direkt im Browser, dort läuft die Kartenkammer auch: ', 'If it has no certificate, open it directly in the browser, Kartenkammer runs there too: '), h('a', { href: r.plain, target: '_blank', rel: 'noopener' }, r.plain)), r.guess && h('div.row', btn(tr('Trotzdem speichern', 'Save anyway'), () => keep(r.guess), 'small')));
    };
    const go = btn(tr('Verbinden', 'Connect'), search, 'blue'); tell(); fill(box, input, h('div.row', go), says);
  };
  draw(); return h('div.field', h('span.label', tr('Spielserver', 'Game server')), pick, box, about);
}

/** Sprachwahl für Einstellungen und Begrüßung. Jede Sprache steht in ihrer eigenen Schreibweise da. */
export function languageField(done, label = tr('Sprache', 'Language')) {
  const box = chips(languages().map((l) => ({ value: l.code, label: h('span', { lang: l.code }, l.name) })), settings.lang, async (v) => { if (v === settings.lang) return; box.inert = true; await changeLanguage(v); if (settings.cards) setSetting('cards', packs.inLanguage(settings.cards)); done(); }, label);
  return field(label, box);
}

export function openSettings(app) {
  const s = sheet(tr('Einstellungen', 'Settings')); const head = (t) => h('h3.section-t', t);
  const draw = () => {
    const set = (k) => (v) => { setSetting(k, v); };
    fill(s.body, languageField(async () => { s.close(); if (!app.table) await app.home(); openSettings(app); }), h('div', btn(tr('Übersetzungen verbessern oder neue Sprache anfangen', 'Improve translations or start a new language'), async () => { const { openTranslations } = await import('./uebersetzen.js'); s.close(); openTranslations(app); }, 'small')),
      sizeField(), deckField(), h('div', btn(tr('Alle Kartensets, Tischtücher und Münzen', 'All card sets, tablecloths and coins'), async () => { const { openWorkshop } = await import('./workshop.js'); s.close(); openWorkshop(app, 'cards'); }, 'small')),
      head(tr('Spielen', 'Playing')),
      field(tr('Karte spielen mit', 'Play a card with'), chips([{ value: 'one', label: tr('einmal tippen', 'one tap') }, { value: 'two', label: tr('zweimal tippen', 'two taps') }], settings.tap, set('tap'))), h('p.note', tr('Karten lassen sich auch immer auf den Tisch ziehen. Bei Patiencen geht eine angetippte Karte mit aktiver Spielhilfe sofort an den besten Platz, weil du jeden Zug zurücknehmen kannst. Nur bei Pyramide tippst du erst eine Karte an und dann ihren Partner. Das Ziel bestimmst du selbst, wenn du die Karte ziehst.', 'You can always drag cards onto the table as well. In solitaire games with active game help a tapped card goes to the best place at once, because you can undo every move. Only in Pyramid you tap one card and then its partner. To choose the target yourself, drag the card.')),
      helpField(settings.help, set('help')), paceField(settings.pace, set('pace')),
      toggle(tr('Einsteigerhilfe', 'Beginner help'), settings.hints, set('hints'), tr('Kurze Erklärungen am Tisch, wenn du dran bist. Nur mit aktiver Spielhilfe', 'Short explanations at the table when it is your turn. Only with active game help')),
      h('div.row', btn(tr('Kurze Anleitung', 'Quick guide'), async () => { const { openWelcome } = await import('./willkommen.js'); if (!app.table) s.close(); openWelcome(app); })),
      head(tr('Bild und Ton', 'Picture and sound')),
      field(tr('Lautstärke', 'Volume'), h('input.range', { type: 'range', min: '0', max: '1', step: '0.1', value: String(settings.sound), 'aria-label': tr('Lautstärke', 'Volume'), oninput: (e) => { unlock(); setSetting('sound', Number(e.target.value)); play('trick'); } })), h('div.row', btn(tr('Töne anhören', 'Listen to the sounds'), openSounds)),
      toggle(tr('Röhrenmonitor', 'CRT screen'), settings.crt, set('crt'), tr('Feine Bildzeilen über allem', 'Fine scan lines over everything')), toggle(tr('Bewegung', 'Motion'), settings.motion, set('motion'), tr('Ausschalten für ein ruhiges Bild', 'Turn off for a calm picture')),
      head(tr('Online', 'Online')), serverField(app),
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

export function openAbout() {
  const page = (title, show) => h('button.link', { type: 'button', style: { textAlign: 'start', minHeight: '32px' }, onclick: show }, title);
  const day = new Date(`${APP_DATE}T12:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
  const s = sheet(tr('Über die Kartenkammer', 'About Kartenkammer')); const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  s.body.append(h('p', tr('Eine freie Sammlung klassischer Kartenspiele. Gespielt wird um Spielgeld ohne Wert, es gibt keine Werbung und keine Käufe.', 'A free collection of classic card games. You play for worthless play money, with no ads and no purchases.')), h('p', tr(`Version ${bridge.info?.version || APP_VERSION} vom ${day}, Kennung ${STAND}`, `Version ${bridge.info?.version || APP_VERSION}, ${day}, build ${STAND}`)),
    h('div.stack-v', page(tr('Impressum', 'Legal notice'), openImprint), page(tr('Datenschutz', 'Privacy'), openPrivacy), operator() && page(tr('Nachricht an den Betreiber', 'Message to the operator'), openContact), link(`${config.source}/blob/main/CHANGELOG.md`, tr('Was ist neu?', 'What is new?')), link(config.source, tr('Quelltext (AGPL-3.0)', 'Source code (AGPL-3.0)')), link('assets/fonts/LICENSE-Jersey.txt', tr('Schrift Jersey (OFL)', 'Jersey font (OFL)')), link('assets/fonts/LICENSE-Grenze.txt', tr('Schrift Grenze (OFL)', 'Grenze font (OFL)'))));
}
