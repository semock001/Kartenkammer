/*
 * Übersetzungen: Texte verbessern, eine neue Sprache anfangen, ausprobieren, sichern und einreichen.
 * Alles bleibt auf diesem Gerät (eigene.js), bis jemand es selbst einreicht. Wie es ins Spiel kommt: docs/UEBERSETZEN.md
 */
import { h, fill } from '../dom.js';
import { tr, tx, num, languages, loadLanguage, changeLanguage } from '../i18n.js';
import { settings } from '../store.js';
import { LANGS, isSource, problem } from '../sprache.js';
import * as mine from '../eigene.js';
import * as packs from '../packs.js';
import { config } from '../config.js';
import { bridge } from '../nearby/bridge.js';
import { operator } from '../betreiber.js';
import { btn, sheet, chips, field, toast, confirmSheet } from './common.js';

const MANY = '{#0:karta|karte|karata}';
const PAGE = 25; const LINK = 6000;   // bis zu dieser Länge passt der Text in die Adresse, und GitHub hat das Feld schon ausgefüllt
const SUGGEST = 'it nl pl cs sk da sv nb fi et lv lt hu ro hr sr-Latn sl bg uk ru el tr sq ca gl eu is ga cy id ms vi fil sw af zh-Hans zh-Hant ja ko hi bn ta te th'.split(' ');
const nameOf = (code) => { try { const n = new Intl.DisplayNames([code], { type: 'language' }).of(code); return n && n !== code ? n[0].toLocaleUpperCase(code) + n.slice(1) : code; } catch { return code; } };
const json = async (file) => { const r = await fetch(file); if (!r.ok) throw new Error(file); return r.json(); };

/** at: { lang, name } öffnet gleich diese Sprache */
export function openTranslations(app, at = null) {
  const s = sheet(tr('Übersetzungen', 'Translations'), { wide: true, onclose: async () => { if (!changed) return; await loadLanguage(); if (!app.table) app.home(); } });
  let changed = false;   // etwas an der eingestellten Sprache geändert: nach dem Schließen neu zeichnen

  /* --- Übersicht --- */
  const overview = async () => {
    let done = {}; try { done = await json('sprachen/index.json'); } catch { /* ohne Netz keine Prozente */ }
    const row = (l) => { const own = mine.entry(l.code)?.anzahl || 0; return h('div.pack', h('b', { lang: l.code }, l.name), h('small.note', [done[l.code] && tr(`zu ${num(done[l.code].fertig)} % fertig`, `${num(done[l.code].fertig)}% done`), own ? tr(`${num(own)} ${own === 1 ? 'eigener Text' : 'eigene Texte'}`, `${num(own)} ${own === 1 ? 'text' : 'texts'} of your own`) : ''].filter(Boolean).join(', ')), h('div.foot', btn(tr('Öffnen', 'Open'), () => editor(l.code, l.name), 'small'))); };
    fill(s.body, h('div.stack-v', { style: { gap: '16px' } },
      h('p', tr('Ein Satz klingt schief? Deine Sprache fehlt? Hier kannst du Texte ändern oder eine neue Sprache anfangen. Du siehst das Ergebnis sofort in der App, und wenn du willst, reichst du es für alle ein.', 'Does a sentence sound off? Is your language missing? Here you can change texts or start a new language. You see the result in the app right away, and if you like, you can submit it for everyone.')),
      h('div.packs', languages().filter((l) => !isSource(l.code)).map(row)),
      h('div.row', btn(tr('Neue Sprache', 'New language'), start, 'gold'), loader()),
      h('p.note', tr('Deutsch und Englisch stehen direkt im Quelltext. Fehler darin meldest du am besten über das Kontaktformular.', 'German and English are part of the source code. The best way to report mistakes there is the contact form.'))));
    s.foot.hidden = true;
  };

  const loader = () => {
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
      const f = file.files[0]; file.value = ''; if (!f) return; let got; try { got = mine.unpack(JSON.parse(await f.text())); } catch { got = { fehler: 'format' }; }
      if (got.fehler || !got.anzahl) { toast(tr('Das ist keine Übersetzungsdatei der Kartenkammer.', 'This is not a Kartenkammer translation file.'), true); return; }
      const { texte } = await mine.load(got.sprache); for (const [area, d] of Object.entries(got.texte)) texte[area] = { ...texte[area], ...d }; await mine.save(got.sprache, got.name, texte); changed ||= got.sprache === settings.lang;
      toast(tr(`${num(got.anzahl)} Texte geladen.`, `${num(got.anzahl)} texts loaded.`)); editor(got.sprache, LANGS[got.sprache]?.name || got.name);
    } }); return [file, btn(tr('Datei laden', 'Load file'), () => file.click())];
  };

  /* --- Neue Sprache --- */
  const start = () => {
    const have = new Set(languages().map((l) => l.code)); const list = SUGGEST.filter((c) => !have.has(c)).map((code) => ({ code, name: nameOf(code) })).sort((a, b) => a.name.localeCompare(b.name));
    const name = h('input.input', { type: 'text', maxlength: '40', autocomplete: 'off' }); const code = h('input.input', { type: 'text', maxlength: '12', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false', placeholder: 'it' }); const says = h('div', { role: 'status' });
    const choose = () => { const l = list.find((x) => x.code === pick.value); if (l) { name.value = l.name; code.value = l.code; } other.hidden = !!l; }; const pick = h('select.select', { onchange: () => choose() }, list.map((l) => h('option', { value: l.code }, l.name)), h('option', { value: '' }, tr('andere Sprache', 'another language')));
    const other = h('div.stack-v', { hidden: true, style: { gap: '12px' } }, field(tr('Name der Sprache, wie sie sich selbst nennt', 'Name of the language in the language itself'), name), field(tr('Kürzel, zum Beispiel it oder pt-BR', 'Code, for example it or pt-BR'), code)); choose();
    const go = async () => {
      const c = code.value.trim(); const n = name.value.trim(); if (!mine.isCode(c) || !n) { fill(says, h('p.note.warn', tr('Trag bitte einen Namen und ein Kürzel aus zwei oder drei kleinen Buchstaben ein.', 'Please enter a name and a code of two or three lower-case letters.'))); return; }
      if (!have.has(c)) await mine.save(c, n, {}); editor(c, n);
    };
    fill(s.body, h('div.stack-v', { style: { gap: '16px' } }, field(tr('Sprache', 'Language'), pick), other, says,
      h('p.note', tr('Du musst nicht alles übersetzen. Was fehlt, erscheint auf Englisch. Fang am besten mit der Oberfläche an und nimm dann ein Spiel, das du gut kennst.', 'You do not have to translate everything. Whatever is missing appears in English. It is best to start with the interface and then take a game you know well.'))));
    s.footer(btn(tr('Zurück', 'Back'), overview), btn(tr('Anfangen', 'Start'), go, 'gold'));
  };

  /* --- Bearbeiten --- */
  const editor = async (lang, name) => {
    const own = (await mine.load(lang)).texte; let area = 'app'; let show = LANGS[lang] ? 'all' : 'open'; let find = ''; let shown = PAGE; let entries = []; const base = new Map();
    const list = h('div.stack-v', { style: { gap: '12px' } }); const count = h('p.note', { role: 'status' }); const total = () => Object.values(own).reduce((n, d) => n + Object.keys(d).length, 0);
    const mayTry = h('div'); const tryIt = () => fill(mayTry, settings.lang === lang ? h('p.note', tr('Die App läuft gerade in dieser Sprache.', 'The app is running in this language right now.')) : btn(tr('App auf diese Sprache stellen', 'Switch the app to this language'), async () => { changed = false; await changeLanguage(lang); if (app.table) { tryIt(); return; } s.close(); await app.home(); openTranslations(app, { lang, name }); }, 'small'));

    /** Alle Texte eines Bereichs: { en, de, there } */
    const open = async () => {
      fill(list, h('p.note', tr('Wird geladen …', 'Loading …')));
      try {
        const source = await json(`sprachen/quelle/${area}.json`); if (!base.has(area)) base.set(area, LANGS[lang] ? await Promise.all([json(`sprachen/${lang}/start.json`), area === 'app' ? {} : json(`sprachen/${lang}/${area}.json`).catch(() => ({}))]).then(([a, b]) => ({ ...a[area], ...b.lektion, ...b.regeln })) : {});
        entries = Object.values(source).flatMap((d) => Object.entries(d).map(([en, de]) => ({ en, de })));
      } catch { entries = []; fill(list, h('p.note.warn', tr('Die Texte lassen sich gerade nicht laden. Dafür brauchst du eine Internetverbindung.', 'The texts cannot be loaded right now. You need an internet connection for that.'))); return; }
      draw();
    };
    const textOf = (en) => own[area]?.[en] ?? base.get(area)?.[en] ?? '';
    const draw = () => {
      const q = find.toLowerCase(); const hits = entries.filter(({ en, de }) => (show === 'all' || (show === 'open' ? !textOf(en) : own[area]?.[en])) && (!q || en.toLowerCase().includes(q) || de.toLowerCase().includes(q) || textOf(en).toLowerCase().includes(q)));
      count.textContent = tr(`${num(hits.length)} ${hits.length === 1 ? 'Text' : 'Texte'}`, `${num(hits.length)} ${hits.length === 1 ? 'text' : 'texts'}`);
      fill(list, hits.length ? hits.slice(0, shown).map(card) : h('p', show === 'open' && !q ? tr('Hier fehlt nichts mehr.', 'Nothing is missing here.') : tr('Nichts gefunden.', 'Nothing found.')), hits.length > shown && h('div.row', btn(tr('Mehr zeigen', 'Show more'), () => { shown += PAGE; draw(); }))); foot();
    };
    const card = ({ en, de }) => {
      const says = h('small', { role: 'status' }); const usual = base.get(area)?.[en]; const first = settings.lang === 'de' && de ? [de, en] : [en, de];
      const box = h('textarea.input', { rows: String(Math.min(6, 1 + Math.floor(en.length / 48))), lang, 'aria-label': en.slice(0, 80), onchange: () => keep() }); box.value = textOf(en);
      const reset = btn(tr('Zurücksetzen', 'Reset'), () => { box.value = usual || ''; keep(); }, 'muted small'); const mark = () => { reset.hidden = !own[area]?.[en]; };
      const keep = async () => {
        const x = box.value.replace(/\s+$/, '') && /^\s*/.exec(en)[0] + box.value.trim() + /\s*$/.exec(en)[0]; const p = x && problem(en, x, lang);
        if (p) { fill(says, h('span.warn', p.kind === 'missing' ? tr(`Der Platzhalter ${p.what} fehlt.`, `The placeholder ${p.what} is missing.`) : tr(`Das passt nicht: ${p.what}`, `This does not fit: ${p.what}`))); return; }
        if (!x || x === usual) delete own[area]?.[en]; else (own[area] ||= {})[en] = x;
        try { await mine.save(lang, name, own); changed ||= lang === settings.lang; fill(says, tr('Gespeichert', 'Saved')); } catch { fill(says, h('span.warn', tr('Das Gerät hat keinen Platz mehr oder erlaubt kein Speichern.', 'The device is out of space or does not allow saving.'))); } mark(); foot();
      };
      mark(); return h('div.panel.text-card', h('p', first[0]), first[1] && first[1] !== first[0] && h('p.note', first[1]), box, h('div.row.between', says, reset));
    };
    const foot = () => { const n = total(); s.footer(btn(tr('Zurück', 'Back'), overview), btn(tr('Einreichen', 'Submit'), () => submit(lang, name, own), 'gold', { disabled: !n })); };

    const areas = [['app', tr('Oberfläche und alles Gemeinsame', 'Interface and everything shared')], ...packs.all('game').filter((p) => !p.imported).map((p) => [p.id, tx(p.manifest.name)]).sort((a, b) => a[1].localeCompare(b[1]))];
    const search = h('input.input', { type: 'search', placeholder: tr('Suchen', 'Search'), 'aria-label': tr('Suchen', 'Search'), oninput: () => { find = search.value.trim(); shown = PAGE; clearTimeout(search.wait); search.wait = setTimeout(draw, 200); } });
    fill(s.body, h('div.stack-v', { style: { gap: '14px' } }, h('div.row.between', h('h3.section-t', { lang }, name), mayTry),
      field(tr('Bereich', 'Section'), h('select.select', { onchange: (e) => { area = e.target.value; shown = PAGE; open(); } }, areas.map(([v, l]) => h('option', { value: v }, l)))),
      chips([{ value: 'open', label: tr('Fehlende', 'Missing') }, { value: 'own', label: tr('Eigene', 'Mine') }, { value: 'all', label: tr('Alle', 'All') }], show, (v) => { show = v; shown = PAGE; draw(); }, tr('Welche Texte', 'Which texts')), search,
      h('details.fold', h('summary', tr('Was bedeuten {0} und **?', 'What do {0} and ** mean?')), h('p', tr('Für {0}, {1} und {s0} setzt das Spiel etwas ein: eine Zahl, eine Karte oder einen Namen. Sie müssen in deinem Satz auch vorkommen, die Reihenfolge ist egal. Zwischen ** steht Fettgedrucktes.', 'The game puts something in for {0}, {1} and {s0}: a number, a card or a name. They must appear in your sentence too, in any order. Text between ** is printed in bold.')),
        LANGS[lang]?.forms && h('p', tr(`Steht vor dem Eingesetzten ein Artikel, hilft ${Object.keys(LANGS[lang].forms).map((k) => `{${k}:0}`).join(', ')}. Die App wählt dann die richtige Form.`, `If an article comes before what is put in, use ${Object.keys(LANGS[lang].forms).map((k) => `{${k}:0}`).join(', ')}. The app then picks the right form.`)),
        LANGS[lang]?.caseOf && h('p', tr(`Braucht das Eingesetzte einen anderen Fall, hilft ${LANGS[lang].caseOf.slice(1).map((k) => `{${k}:0}`).join(', ')} für Akkusativ, Genitiv, Dativ und Instrumental. Nach einer Zahl wählt ${MANY} das passende Wort für 1, 2 bis 4 und ab 5.`, `If what is put in needs another case, use ${LANGS[lang].caseOf.slice(1).map((k) => `{${k}:0}`).join(', ')} for accusative, genitive, dative and instrumental. After a number, ${MANY} picks the right word for 1, 2 to 4, and 5 or more.`))),
      count, list, h('div.row', { style: { flexWrap: 'wrap' } }, btn(tr('Datei sichern', 'Save file'), () => (total() ? saveFile(lang, name, own) : toast(tr('Du hast noch nichts geändert.', 'You have not changed anything yet.'))), 'small'), loader(),
        btn(LANGS[lang] ? tr('Eigene Texte löschen', 'Delete my texts') : tr('Sprache löschen', 'Delete language'), async () => { if (!await confirmSheet(tr('Wirklich löschen?', 'Really delete?'), tr(`Deine ${num(total())} Texte für ${name} werden von diesem Gerät gelöscht.`, `Your ${num(total())} texts for ${name} will be deleted from this device.`), tr('Löschen', 'Delete'))) return; await mine.drop(lang); if (settings.lang === lang) { changed = true; await loadLanguage(); } overview(); }, 'muted small'))));
    tryIt(); foot(); open();
  };
  if (at) editor(at.lang, at.name); else overview();
}

/* --- Weitergeben --- */
const fileName = (lang, by) => `${lang}-${by.toLowerCase().normalize('NFD').replace(/[^a-z\d]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'beitrag'}-${new Date().toISOString().slice(0, 16).replace(/\D/g, '')}.json`;
async function copy(text, done) { try { await navigator.clipboard.writeText(text); toast(done); return true; } catch { toast(tr('Kopieren hat nicht geklappt.', 'Copying did not work.'), true); return false; } }
async function saveFile(lang, name, texte, by = '') {
  const text = `${JSON.stringify(mine.pack(lang, name, texte, by), null, 1)}\n`; const file = fileName(lang, by);
  if (bridge.here) { await navigator.share({ text }).catch(() => {}); return; }   // die Android-App kann Text weitergeben, aber keine Datei ablegen
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: file }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function submit(lang, name, texte) {
  const s = sheet(tr('Übersetzung einreichen', 'Submit translation')); const by = h('input.input', { type: 'text', maxlength: '60', autocomplete: 'nickname', placeholder: tr('freiwillig', 'optional') }); const n = Object.values(texte).reduce((k, d) => k + Object.keys(d).length, 0);
  const text = () => `${JSON.stringify(mine.pack(lang, name, texte, by.value.trim()), null, 1)}\n`;
  const github = async () => {
    const at = `${config.source}/new/main/sprachen/neu?filename=${fileName(lang, by.value.trim())}`; const full = `${at}&value=${encodeURIComponent(text())}`;
    if (full.length <= LINK) { window.open(full, '_blank', 'noopener'); return; }
    if (await copy(text(), tr('Kopiert. Füge den Text auf GitHub in das große Feld ein.', 'Copied. Paste the text into the large field on GitHub.'))) window.open(at, '_blank', 'noopener');
  };
  const small = () => text().length <= 3800;
  const direct = async () => { if (!small()) { toast(tr('Das ist zu viel für eine Nachricht. Nimm bitte den Weg über GitHub oder schick die Datei per E-Mail.', 'That is too much for one message. Please use GitHub or send the file by email.'), true); return; } const { openContact } = await import('./rechtliches.js'); openContact(`${tr('Übersetzung', 'Translation')} ${name}\n\n${text()}`); };
  s.body.append(h('div.stack-v', { style: { gap: '16px' } },
    h('p', tr(`${num(n)} ${n === 1 ? 'Text' : 'Texte'} für ${name}. Nach einer Prüfung kommen sie mit der nächsten Version zu allen.`, `${num(n)} ${n === 1 ? 'text' : 'texts'} for ${name}. After a review they reach everyone with the next version.`)),
    field(tr('Dein Name oder Spitzname', 'Your name or nickname'), by), h('p.note', tr('Was du einreichst, ist öffentlich und steht wie die ganze Kartenkammer unter der freien Lizenz AGPL 3.0.', 'What you submit is public and, like all of Kartenkammer, licensed under the free AGPL 3.0 licence.')),
    h('h3.section-t', tr('Mit GitHub-Konto', 'With a GitHub account')), h('p', tr('GitHub öffnet eine neue Datei mit deinen Texten. Bestätige dort mit „Commit changes“ und dann „Propose changes“. Daraus wird ein Pull Request, also ein Vorschlag an das Projekt.', 'GitHub opens a new file with your texts. Confirm there with “Commit changes” and then “Propose changes”. That creates a pull request, a proposal to the project.')), h('div.row', btn(tr('Auf GitHub einreichen', 'Submit on GitHub'), github, 'gold')),
    h('h3.section-t', tr('Ohne Konto', 'Without an account')), h('p', operator() ? tr('Ein paar Texte passen in eine Nachricht an den Betreiber.', 'A few texts fit into a message to the operator.') : tr('Sichere die Datei und gib sie jemandem mit Konto.', 'Save the file and give it to someone with an account.')), h('div.row', { style: { flexWrap: 'wrap' } }, operator() && btn(tr('Als Nachricht schicken', 'Send as a message'), direct), btn(tr('Datei sichern', 'Save file'), () => saveFile(lang, name, texte, by.value.trim())))));
}
