/* Chat für alle und Flüstern. Geschrieben wird mit Bausteinen, jeder liest sie in seiner Sprache. */
import { h, fill } from '../dom.js';
import { tr, tx, fillIn, locale, countryName, num } from '../i18n.js';
import { settings } from '../store.js';
import * as packs from '../packs.js';
import { blockOf, partsText, searchBlocks } from '../saal.js';
import { btn, chips, sheet, toast, errorText, field, confirmSheet } from './common.js';
import { ensureOnline, joinTable, gameName, together } from './online.js';

const MAX = 4;
const time = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
/** Fragt nach dem, was in die Lücke gehört. Gibt den Wert oder null zurück. */
function askValue(kind) {
  return new Promise((ok) => {
    let value = null; const s = sheet({ spiel: tr('Welches Spiel?', 'Which game?'), zahl: tr('Wie viele?', 'How many?'), zeit: tr('Wann?', 'When?') }[kind], { onclose: () => ok(value) }); const take = (v) => { value = v; s.close(); };
    if (kind === 'spiel') {
      const all = together(packs.all('game').filter((p) => !p.imported).map((p) => p.manifest)).map((m) => [m.id, tx(m.name)]).sort((a, b) => a[1].localeCompare(b[1])); const list = h('div.saal-spiele'); const draw = (q = '') => fill(list, all.filter(([, n]) => n.toLowerCase().includes(q.toLowerCase())).map(([id, n]) => h('button.chip.notch', { type: 'button', onclick: () => take(id) }, n)));
      s.body.append(h('input.input', { type: 'search', placeholder: tr('Spiel suchen', 'Find a game'), 'aria-label': tr('Spiel suchen', 'Find a game'), oninput: (e) => draw(e.target.value.trim()) }), list); draw();
    } else if (kind === 'zahl') s.body.append(h('div.saal-spiele', [2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 30, 45, 60].map((n) => h('button.chip.notch', { type: 'button', onclick: () => take(n) }, num(n)))));
    else {
      const now = new Date(); let day = 0; const next = new Date(Math.ceil((Date.now() + 15 * 60e3) / 15 / 60e3) * 15 * 60e3); if (next.getDate() !== now.getDate()) day = 1;
      const names = Array.from({ length: 7 }, (_, i) => ({ value: i, label: i < 2 ? new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(i, 'day') : new Date(now.getFullYear(), now.getMonth(), now.getDate() + i).toLocaleDateString(locale(), { weekday: 'long' }) }));
      const clock = h('input.input', { type: 'time', step: '300', value: `${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}`, 'aria-label': tr('Uhrzeit', 'Time of day') }); const says = h('div', { role: 'status' });
      const go = () => { const [a, b] = clock.value.split(':').map(Number); if (!Number.isInteger(a)) return; const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, a, b).getTime(); if (at < Date.now() - 5 * 60e3) { fill(says, h('p.note.warn', tr('Das ist schon vorbei.', 'That is already over.'))); return; } take(at); };
      s.body.append(field(tr('Tag', 'Day'), chips(names, day, (v) => { day = v; })), field(tr('Uhrzeit', 'Time of day'), clock), says, h('p.note', tr('Jeder sieht die Zeit in seiner eigenen Zeitzone.', 'Everyone sees the time in their own time zone.'))); s.footer(btn(tr('Übernehmen', 'Use this'), go, 'gold'));
    }
  });
}

/** Knopf zum Chat mit der Zahl ungelesener Nachrichten. Er zeigt sich, sobald man schon einmal online war. */
export function chatButton(app, cls = 'blue') {
  const badge = h('span.badge'); const b = btn([tr('Chat', 'Chat'), badge], () => openSaal(app), cls); b.classList.add('chat-btn');
  const draw = () => { const n = app.saal.news; badge.textContent = num(n); badge.hidden = !n; b.hidden = app.online.state === 'online' ? !app.saal.ready : !(settings.online && settings.name); }; let shown = false;
  const off = app.saal.on('change', () => { if (b.isConnected) shown = true; else if (shown) { off(); return; } draw(); }); draw(); return b;
}

/** Chat öffnen. to: gleich mit dieser Person flüstern, teile und tisch: schon vorbereitet, zum Beispiel aus dem Warteraum */
export async function openSaal(app, { to = null, teile = [], tisch = false } = {}) {
  if (!await ensureOnline(app)) return; const hall = app.saal; if (!hall.ready) { toast(tr('Dieser Spielserver hat noch keinen Chat für alle.', 'This game server does not have a public chat yet.'), true); return; }
  let view = to?.id || 'alle'; if (to) hall.with(to); let tray = [...teile]; let table = tisch; let group = packs.blocks[teile.length ? 1 : 0].id; let find = '';
  const s = sheet(tr('Chat', 'Chat'), { wide: true, onclose: () => { off(); hall.look(null); } }); s.body.classList.add('saal'); hall.join(true); hall.look(view);
  const tabs = h('div.saal-tabs'); const log = h('div.log', { role: 'log', 'aria-live': 'polite' }); const bench = h('div.saal-bank'); const tools = h('div.saal-tools');

  const openTable = () => { const l = app.backend === app.online ? app.online.lobby : null; return l && l.state === 'open' && !l.tournament && !l.circle ? l : null; };
  const enter = async (t) => { if (app.backend.lobby) { toast(tr('Du sitzt schon an einem Tisch. Steh erst auf.', 'You are already at a table. Leave it first.'), true); return; } await joinTable(app, { id: t.id, name: t.name, locked: t.passwort && !t.karte, karte: t.karte }, () => s.close()); };
  const card = (t, mine) => h('span.saal-tisch', h('b', gameName(t.spiel, app)), h('small', t.name, t.passwort && !t.karte && !mine ? `, ${tr('mit Passwort', 'with a password')}` : ''), !mine && btn(tr('Beitreten', 'Join'), () => enter(t), 'green small'));
  const line = (m) => {
    const mine = m.from.id === hall.me; const table = m.tisch || m.einladung;
    return h(`div.msg${mine ? '.mine' : ''}`, h('time', { datetime: new Date(m.at).toISOString() }, time(m.at)), mine ? h('b', tr('Du', 'You')) : h('button.who', { type: 'button', onclick: () => person(m.from, m) }, m.from.name), h('span.text', m.text ?? (m.einladung ? (mine ? tr('Einladung an deinen Tisch', 'Invitation to your table') : tr('Komm an meinen Tisch!', 'Come to my table!')) : partsText(m.teile))), table && card(table, mine));
  };
  const person = (who, m) => {
    const p = sheet(who.name); p.body.append(h('div.stack-v', { style: { gap: '12px' } }, who.country && h('p.note', countryName(who.country)),
      btn(tr('Anflüstern', 'Whisper'), () => { p.close(); hall.with(who); show(who.id); }, 'gold'),
      btn(tr('Stummschalten', 'Mute'), () => { hall.mute(who); p.close(); if (view === who.id) show('alle'); toast(tr(`${who.name} ist stummgeschaltet. Rückgängig machst du das in der Liste der Anwesenden.`, `${who.name} is muted. You can undo this in the list of people.`)); }, 'muted'),
      m && btn(tr('Nachricht melden', 'Report message'), async () => { if (!await confirmSheet(tr('Nachricht melden?', 'Report this message?'), tr('Der Betreiber bekommt den Text und den Namen.', 'The operator receives the text and the name.'), tr('Melden', 'Report'))) return; try { await hall.report(m.id); toast(tr('Gemeldet. Danke!', 'Reported. Thank you!')); p.close(); } catch (e) { toast(errorText(e), true); } }, 'muted')));
  };
  const people = () => {
    const p = sheet(tr('Wer ist da?', 'Who is here?')); const list = hall.people.filter((x) => x.id !== hall.me); const muted = [...hall.stumm];
    p.body.append(h('div.stack-v', { style: { gap: '10px' } }, list.length ? list.map((x) => h('button.saal-person', { type: 'button', onclick: () => { p.close(); person(x); } }, h('img.pix', { src: packs.avatarUrl(x.avatar), alt: '' }), h('b', x.name), h('small', x.tisch ? tr(`am Tisch: ${gameName(x.tisch, app)}`, `at a table: ${gameName(x.tisch, app)}`) : tr('hat Zeit', 'is free')))) : h('p.note', tr('Gerade ist sonst niemand im Chat. Schau später wieder vorbei oder eröffne einen Tisch.', 'Nobody else is in the chat right now. Come back later or open a table.')), hall.n > list.length + 1 && h('p.note', tr(`und ${num(hall.n - list.length - 1)} weitere`, `and ${num(hall.n - list.length - 1)} more`)),
      muted.length > 0 && [h('h3.section-t', tr('Stummgeschaltet', 'Muted')), muted.map(([id, name]) => h('div.row.between', h('span', name), btn(tr('Wieder hören', 'Unmute'), () => { hall.mute({ id, name }, false); p.close(); }, 'small')))]));
  };

  const send = async () => {
    if (!tray.length) return; const parts = tray; const with_ = table; tray = []; table = false; drawBench();
    try { if (view === 'alle') await hall.say(parts, with_); else await hall.whisper(view, { teile: parts }); } catch (e) { toast(errorText(e), true); if (!tray.length) { tray = parts; table = with_; drawBench(); } }
  };
  const add = async (b) => { if (tray.length >= MAX) { toast(tr(`Höchstens ${MAX} Bausteine je Nachricht.`, `At most ${MAX} phrases per message.`)); return; } let part = b.id; if (b.luecke) { const v = await askValue(b.luecke); if (v == null) return; part = [b.id, v]; } tray.push(part); find = ''; drawBench(); drawTools(); if (matchMedia('(pointer: fine)').matches) tools.querySelector('input')?.focus(); };
  const invite = async () => { try { await hall.whisper(view, { einladung: true }); } catch (e) { toast(errorText(e), true); } };

  const drawBench = () => {
    const l = openTable(); const go = btn(tr('Senden', 'Send'), send, 'gold', { disabled: !tray.length });
    fill(bench, h('div.saal-satz', tray.length ? tray.map((x, i) => { const [id, v] = Array.isArray(x) ? x : [x]; const b = blockOf(id); return h('button.chip.notch.on', { type: 'button', title: tr('Entfernen', 'Remove'), 'aria-label': tr(`${partsText([x])} entfernen`, `Remove ${partsText([x])}`), onclick: () => { tray.splice(i, 1); drawBench(); } }, partsText([x]), ' ✕'); }) : h('span.note', tr('Wähle hier deine Bausteine.', 'Pick your phrases here.'))), go,
      view === 'alle' && l?.listed && h('label.saal-mit', h('input', { type: 'checkbox', checked: table, onchange: (e) => { table = e.target.checked; } }), tr('Meinen Tisch anhängen', 'Attach my table')));
  };
  const drawTools = () => {
    const chip = (b) => h('button.chip.notch', { type: 'button', onclick: () => add(b) }, fillIn(b.text, b.luecke && '…').replace(/…[.。।]$/, '…'));
    const box = h('div.saal-steine'); const list = () => (find ? searchBlocks(find) : packs.blocks.find((g) => g.id === group).bausteine); const fillBox = () => fill(box, list().map(chip), find && !list().length && h('p.note', tr('Dazu gibt es keinen Baustein.', 'There is no phrase for that.')));
    const input = h('input.input', { type: 'text', value: find, maxlength: '40', autocomplete: 'off', enterkeyhint: 'send', placeholder: tr('Suchen, zum Beispiel gg', 'Search, for example gg'), 'aria-label': tr('Baustein suchen', 'Find a phrase'), oninput: () => { find = input.value.trim(); cats.hidden = !!find; fillBox(); }, onkeydown: (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const [first] = searchBlocks(input.value); if (first && input.value.trim()) add(first); else if (!input.value.trim()) send(); } });
    const cats = chips(packs.blocks.map((g) => ({ value: g.id, label: tx(g.name) })), group, (v) => { group = v; fillBox(); toGroup(); }, tr('Thema', 'Topic')); const toGroup = () => { const on = cats.querySelector('[aria-pressed="true"]'); if (on) cats.scrollLeft = on.offsetLeft - cats.offsetLeft - 40; }; cats.classList.add('saal-gruppen'); const w = view !== 'alle' && hall.whispers.get(view);
    const text = w?.free && h('input.input', { maxlength: '200', autocomplete: 'off', placeholder: tr('Oder frei schreiben', 'Or write freely'), 'aria-label': tr('Nachricht', 'Message') });
    fill(tools, w && h('div.row', { style: { flexWrap: 'wrap' } }, openTable() && btn(tr('An meinen Tisch einladen', 'Invite to my table'), invite, 'green small')),
      text ? h('form.row', { onsubmit: async (e) => { e.preventDefault(); const x = text.value.trim(); if (!x) return; text.value = ''; try { await hall.whisper(view, { text: x }); } catch (err) { toast(errorText(err), true); if (!text.value) text.value = x; } } }, h('div.grow', text), h('button.btn', { type: 'submit' }, tr('Flüstern', 'Whisper'))) : w && h('p.note', tr('Frei schreiben könnt ihr, sobald ihr euch beide geschrieben habt.', 'You can write freely once you have both written to each other.')),
      input, cats, box); cats.hidden = !!find; fillBox(); toGroup();
  };
  const drawTabs = () => {
    const one = (id, label, n) => h(`button.chip.notch`, { type: 'button', 'aria-pressed': String(view === id), onclick: () => show(id) }, label, n ? h('span.badge', num(n)) : '');
    fill(tabs, one('alle', tr('Alle', 'Everyone'), view === 'alle' ? 0 : hall.unread), [...hall.whispers].map(([id, w]) => one(id, w.who.name, view === id ? 0 : w.unread)), h('button.chip.notch.leute', { type: 'button', onclick: people }, tr(`${num(hall.n)} da`, `${num(hall.n)} here`)));
  };
  let shownLast = null; const drawLog = () => {
    const list = view === 'alle' ? hall.log : hall.whispers.get(view)?.list || []; const last = list.at(-1)?.id; const down = log.scrollHeight - log.scrollTop - log.clientHeight < 60 || shownLast === null;
    fill(log, list.length ? list.map(line) : h('p.note', view === 'alle' ? tr('Noch ist es still. Sag hallo! Du schreibst mit fertigen Bausteinen, und jeder liest sie in seiner eigenen Sprache.', 'It is quiet so far. Say hello! You write with ready-made phrases, and everyone reads them in their own language.') : tr('Was ihr hier schreibt, sehen nur ihr beide.', 'Only the two of you can see what you write here.'))); if (down || last !== shownLast) requestAnimationFrame(() => { log.scrollTop = list.length ? log.scrollHeight : 0; }); shownLast = last;
  };
  const show = (id) => { view = id; shownLast = null; hall.look(id); if (id !== 'alle') table = false; drawTabs(); drawLog(); drawBench(); drawTools(); };
  let free = null; const off = hall.on('change', (e) => { if (!s.el.isConnected) return; if (view !== 'alle' && !hall.whispers.has(view)) { show('alle'); return; } if (e?.new === view) hall.look(view); drawTabs(); drawLog(); const f = view !== 'alle' && hall.whispers.get(view)?.free; if (f !== free) { free = f; drawTools(); } });
  s.body.append(tabs, log, bench, tools); show(view); log.tabIndex = 0;
}
