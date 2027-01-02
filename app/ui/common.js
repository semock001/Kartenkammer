/* Wiederkehrende Bausteine: Fenster, Hinweise, Symbole, Bilder. */
import { h, fill, add } from '../dom.js';
import { masculine } from '../words.js';
import { tr, tx, translator } from '../i18n.js';
import { play } from '../audio.js';
import * as packs from '../packs.js';
import { layer } from '../nav.js';
import { defaultOptions, deviations, optionOpen } from '../../core/runtime.js';

export function suitIcon(code) {
  const german = 'CSHD'.includes(code) && packs.suitRename()?.[code];
  return h('i.suit', { style: { backgroundImage: `url("${packs.suitImage(code) || `assets/suits/${'CSHDGN'.includes(code) ? code : 'G'}${german ? '-de' : ''}.png`}")` }, 'aria-hidden': 'true' });
}
/** Farbnamen an das gewählte Kartenset anpassen („Kreuz“ → „Eichel“), wenn ein Farbsymbol dabei ist. Steht eine Zahl dabei („Kreuz 140“), bleibt sie stehen. */
export function suitText(text, code) {
  const n = code && packs.suitRename()?.[code]; const own = tx(text);
  return n && (translator() || /^\D+ \d+$/.test(own)) ? deckWords(own) : n ? tx(n) : own;
}

/** Farb- und Bildnamen in Spieltexten an ein deutsches Blatt anpassen („Kreuz-Dame“ → „Eichel-Ober“). */
export function deckWords(text) {
  const names = packs.suitRename(); if (!names) return text; const to = translator(); if (to) return to.deck(text, names);
  const usual = { J: tr('Bube', 'Jack'), Q: tr('Dame', 'Queen') }; const pick = (k) => { const n = names[k]; const x = n && (typeof n === 'string' ? n : tx(n)); return x === usual[k] ? null : x; };   // heißt der Bube auch hier Bube, bleibt „mit dem Buben“ stehen
  const words = tr('Kreuz C|Pik S|Herz H|Karo D|Buben J|Bube J|Damen Q|Dame Q', 'clubs C|spades S|hearts H|diamonds D|jacks J|jack J|queens Q|queen Q').split('|').map((w) => w.split(' '));
  let out = /er$/.test(tr(pick('Q') || '', '')) ? masculine(text) : text; words.forEach(([w, k], i) => { if (pick(k)) out = out.replace(new RegExp(`(?<![\\p{L}])${w}(?![\\p{L}])`, 'giu'), (m) => (m[0] === m[0].toLowerCase() ? `\u0001${i}l\u0002` : `\u0001${i}u\u0002`)); });
  out = out.replace(/\u0003/g, () => `${pick('Q')}n`).replace(/\u0004/g, () => (pick('J') ? `${pick('J')}n` : 'Buben')); return out.replace(/\u0001(\d)([lu])\u0002/g, (_, i, c) => { const n = pick(words[i][1]); return !tr(false, true) ? n : 'JQ'.includes(words[i][1]) ? (c === 'l' && n === 'Knight' ? 'knight' : n) + (words[i][0].endsWith('s') ? 's' : '') : c === 'l' ? n.toLowerCase() : n; });
}

export const btn = (label, onclick, cls = '', props = {}) => h(`button.btn${cls ? `.${cls.split(' ').join('.')}` : ''}`, { type: 'button', ...props, onclick: (e) => { play('tap'); onclick?.(e); } }, label);

export function pips(n, max = 5) {
  return h('span.pips', { role: 'img', 'aria-label': tr(`${n} von ${max}`, `${n} of ${max}`) }, Array.from({ length: max }, (_, i) => h(`i${i < n ? '.on' : ''}`)));
}
export const LEVELS = () => ['', tr('leicht', 'easy'), tr('mittel', 'medium'), tr('stark', 'strong'), tr('Profi', 'pro')];
export const levelMark = (l) => h('span.level', { 'data-l': l }, [1, 2, 3, 4].map((n) => h(l >= n ? 'i.on' : 'i')), ` ${LEVELS()[l] || ''}`);

/** open: Was passiert, wenn man auf den Hinweis tippt */
export function toast(text, bad, open) {
  const area = document.getElementById('toasts');
  const el = open ? h('button.toast.notch', { type: 'button', onclick: () => { el.remove(); open(); } }, text) : h(`div.toast.notch${bad ? '.bad' : ''}`, text);
  area.append(el); if (bad) play('error');
  setTimeout(() => el.remove(), Math.max(open ? 6000 : 2600, text.length * 55));
}

/** Tipp neben ein Fenster schließt es. Erst beim Loslassen, sonst träfe derselbe Tipp noch, was darunter liegt. */
export const beside = (close) => { let down = false; return { onpointerdown: (e) => { down = e.target === e.currentTarget; }, onclick: (e) => { if (down && e.target === e.currentTarget) close(); } }; };

const open = [];
/** Öffnet ein Fenster. Gibt { el, body, foot, close } zurück. Zurück-Taste und Escape schließen es. */
export function sheet(title, { wide, onclose } = {}) {
  const before = document.activeElement;
  const body = h('div.body'); const foot = h('footer', { hidden: true });
  const el = h('div.sheet-back', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, ...beside(() => api.close()) },
    h(`div.sheet.pop${wide ? '.wide' : ''}`, h('header', h('h2', title), h('button.icon', { type: 'button', 'aria-label': tr('Schließen', 'Close'), onclick: () => api.close() }, '✕')), body, foot));
  const api = {
    el, body, foot,
    footer(...items) { foot.hidden = false; foot.replaceChildren(); add(foot, items); },
    close() { if (!el.isConnected) return; off(); el.remove(); open.splice(open.indexOf(api), 1); before?.focus?.({ preventScroll: true }); onclose?.(); },
  };
  const off = layer(() => api.close());
  document.body.append(el); open.push(api); el.querySelector('header button').focus({ preventScroll: true });
  return api;
}
export const topSheet = () => open.at(-1);
export const closeSheets = () => { while (open.length) open.at(-1).close(); };
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && open.length) { e.stopImmediatePropagation(); open.at(-1).close(); return; }
  const box = open.at(-1)?.el || document.querySelector('.reader') || document.querySelector('.verdict');
  if (e.key !== 'Tab' || !box) return;
  const items = [...box.querySelectorAll('button, input, select, textarea, a[href], [tabindex="0"]')].filter((x) => !x.disabled && x.offsetParent);
  if (!items.length) return;
  const i = items.indexOf(document.activeElement);
  if (e.shiftKey && i <= 0) { items.at(-1).focus(); e.preventDefault(); } else if (!e.shiftKey && (i === items.length - 1 || i < 0)) { items[0].focus(); e.preventDefault(); }
});

export function confirmSheet(title, text, yes, cls = 'red') {
  return new Promise((resolve) => {
    let answer = false;
    const s = sheet(title, { onclose: () => resolve(answer) });
    s.body.append(h('p', text)); s.footer(btn(tr('Abbrechen', 'Cancel'), () => s.close(), 'muted'), btn(yes, () => { answer = true; s.close(); }, cls));
  });
}

export function toggle(label, value, onchange, help) {
  const el = h('button.toggle', { type: 'button', role: 'switch', 'aria-checked': String(!!value), onclick: () => { value = !value; el.setAttribute('aria-checked', String(value)); play('tap'); onchange(value); } }, h('span', label), help && h('small', help), h('i'));
  return el;
}
export function chips(items, value, onchange, label) {
  const el = h('div.chips', { role: 'group', 'aria-label': label });
  for (const it of items) el.append(h('button.chip.notch', { type: 'button', 'aria-pressed': String(it.value === value), onclick: (e) => { play('tap'); for (const c of el.children) c.setAttribute('aria-pressed', 'false'); e.currentTarget.setAttribute('aria-pressed', 'true'); onchange(it.value); } }, it.label));
  return el;
}
export const field = (label, control) => h('div.field', h('span.label', label), control);

/** Spieltempo in fünf Stufen. Gespeichert wird der Faktor für alle Pausen: 4 heißt viermal so lang. */
export const PACES = [4, 2, 1, 0.5, 0.25];
export const paceLevel = (pace) => PACES.reduce((best, p, i) => (Math.abs(Math.log(p / pace)) < Math.abs(Math.log(PACES[best] / pace)) ? i : best), 2) + 1;
export function paceField(pace, onchange) {
  const words = () => [tr('sehr langsam, viermal so viel Zeit', 'very slow, four times as long'), tr('langsam, doppelt so viel Zeit', 'slow, twice as long'), tr('normal', 'normal speed'), tr('schnell, doppeltes Tempo', 'fast, double speed'), tr('sehr schnell, vierfaches Tempo', 'very fast, four times the speed')];
  const note = h('span.note'); const say = (n) => { note.textContent = `${n}: ${words()[n - 1]}`; input.setAttribute('aria-valuetext', note.textContent); };
  const input = h('input.range', { type: 'range', min: '1', max: '5', step: '1', value: String(paceLevel(pace)), 'aria-label': tr('Spieltempo', 'Game speed'), oninput: (e) => { const n = Number(e.target.value); say(n); play('tap'); onchange(PACES[n - 1]); } });
  say(paceLevel(pace)); return field(tr('Spieltempo', 'Game speed'), h('div.stack-v.pace', input, h('div.ticks', { 'aria-hidden': 'true' }, [1, 2, 3, 4, 5].map((n) => h('span', String(n)))), note));
}

/** Spielhilfe in drei Stufen. Intern heißt die dritte „faul“. */
export const helpName = (mode) => ({ frei: tr('jeder selbst', 'everyone chooses'), aktiv: tr('Aktiv', 'Active'), aus: tr('Aus', 'Off'), faul: tr('Foul', 'Foul') })[mode] || mode;
/** open: mit der Auswahl „jeder selbst“ für Online-Tische. manifest: nennt, was ein Foul in diesem Spiel kostet. */
export function helpField(value, onchange, manifest, open = false) {
  const words = {
    frei: tr('Jeder am Tisch wählt seine Spielhilfe selbst.', 'Everyone at the table picks their own help.'),
    aktiv: tr('Mögliche Karten werden hervorgehoben, und nur Erlaubtes geht. Dazu gibt es Erklärungen und den Tipp-Knopf.', 'Playable cards are highlighted and only legal moves work. You also get explanations and the hint button.'),
    aus: tr('Nichts wird hervorgehoben. Falsche Züge werden mit einem Ton geblockt und gezählt.', 'Nothing is highlighted. Wrong moves are blocked with a sound and counted.'),
    faul: `${tr('Wie „Aus“, aber falsche Züge haben Folgen.', 'Like “Off”, but wrong moves have consequences.')} ${manifest?.foul ? tx(manifest.foul.text) : tr('Je nach Spiel verlierst du die Runde, bekommst Strafpunkte, oder alle sehen es.', 'Depending on the game you lose the round, get penalty points, or everybody sees it.')}`,
  };
  const note = h('p.note', words[value]); const modes = [...(open ? ['frei'] : []), 'aktiv', 'aus', 'faul'];
  return h('div.stack-v', field(tr('Spielhilfe', 'Game help'), chips(modes.map((m) => ({ value: m, label: helpName(m) })), value, (v) => { note.textContent = words[v]; onchange(v); }, tr('Spielhilfe', 'Game help'))), note);
}

/** „Schweinchen“, „ohne Neunen“, „Karlchen: aus“, „Gespielt wird bis: 50 Punkte“: eine abweichende Regel in wenigen Worten. */
export const ruleWord = (d) => (d.main ? tx(d.value) : d.off && /^(mit|with) /i.test(tx(d.label)) ? tr(`ohne ${tx(d.label).slice(4)}`, `without ${tx(d.label).slice(5)}`) : d.value && tx(d.value) === tr('an', 'on') ? tx(d.label) : `${tx(d.label)}: ${tx(d.value)}`);
/** Alle Regeln, die vom Üblichen abweichen, als kleine Schilder. */
export function ruleTags(manifest, options, most = 99) {
  const list = manifest ? deviations(manifest, options) : []; const shown = list.slice(0, most);
  return list.length ? h('span.rule-tags', shown.map((d) => h('span.tag.blue', ruleWord(d))), list.length > most && h('span.tag.muted', tr(`und ${list.length - most} weitere`, `and ${list.length - most} more`))) : null;
}
/** Regeln am Tisch: zuerst, was abweicht, auf Wunsch alles. */
/** Eine Regel mit ihrer Erklärung, die ein Tipp aufklappt. */
const ruleLine = (o, text) => (o.help ? h('details.rule-help', h('summary', text), h('p.note', tx(o.help))) : h('p.note', text));
export function ruleList(manifest, options) {
  const odd = manifest ? deviations(manifest, options) : []; const tags = odd.length ? h('div.stack-v', { style: { gap: '2px' } }, odd.map((d) => ruleLine(manifest.options.find((o) => o.id === d.id), h('span.tag.blue', ruleWord(d))))) : null; const all = h('div.stack-v', { hidden: true, style: { gap: '2px' } }, manifest.options.filter((o) => optionOpen(o, options)).map((o) => ruleLine(o, `${tx(o.label)}: ${o.type === 'toggle' ? (options[o.id] ? tr('an', 'on') : tr('aus', 'off')) : o.type === 'number' ? options[o.id] || tr('zufällig', 'random') : tx(o.choices.find((c) => c.value === options[o.id])?.label)}`)));
  const more = btn(tr('Alle Regeln zeigen', 'Show all rules'), () => { all.hidden = !all.hidden; more.textContent = all.hidden ? tr('Alle Regeln zeigen', 'Show all rules') : tr('Weniger zeigen', 'Show less'); }, 'muted small');
  return h('div.stack-v', tags || h('p.note', tr('Es gelten die üblichen Regeln.', 'The usual rules apply.')), h('div', more), all);
}

/** Hausregeln zum Aufklappen. Am Knopf steht, wie viele vom Üblichen abweichen. */
export function rulesDrawer(manifest, values, onchange = () => {}) {
  if (manifest.options?.some((o) => o.main)) {
    // Die Hauptauswahl (z. B. die Spielart) steht offen da, der Rest bleibt hinter dem Knopf und richtet sich danach
    const rest = h('div'); const draw = () => fill(rest, drawer(manifest, values, onchange)); draw();
    return h('div.stack-v', optionControls({ ...manifest, options: manifest.options.map((o) => (o.main ? { ...o, group: null } : o)) }, values, () => { draw(); onchange(); }, (o) => o.main), rest);
  }
  return drawer(manifest, values, onchange);
}
function drawer(manifest, values, onchange) {
  const name = () => { const n = deviations(manifest, values).filter((d) => !d.main).length; return `${tr('Hausregeln', 'House rules')}${n ? ` (${n})` : ''}`; };
  const usual = defaultOptions(manifest); const count = () => deviations(manifest, values).filter((d) => !d.main).length;
  const undo = btn(tr('Übliche Regeln', 'Usual rules'), () => { for (const o of manifest.options) if (!o.main) values[o.id] = usual[o.id]; draw(); told(); b.focus(); }, 'muted small');
  const told = () => { b.textContent = name(); undo.hidden = !count(); onchange(); }; const form = h('div'); const draw = () => fill(form, optionControls(manifest, values, told, (o) => !o.main)); draw(); undo.hidden = !count();
  const more = h('div', { hidden: true }, form, h('div', { style: { marginTop: '12px' } }, undo));
  const b = btn(name(), () => { more.hidden = !more.hidden; b.setAttribute('aria-expanded', String(!more.hidden)); if (!more.hidden) b.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 'muted small', { 'aria-expanded': 'false' });
  return h('div', b, more);
}

/** Zahl eintippen. Leer heißt 0, also „egal“. */
function numberOption(o, values, onchange) {
  const input = h('input.input', { type: 'text', inputMode: 'numeric', autocomplete: 'off', maxLength: String(o.max).length, placeholder: tr('zufällig', 'random'), 'aria-label': tx(o.label), value: values[o.id] || '' });
  input.addEventListener('input', () => { const n = Number(input.value.replace(/\D/g, '')); if (input.value !== '' && String(n || '') !== input.value) input.value = n || ''; values[o.id] = n >= o.min && n <= o.max ? n : 0; onchange(); });
  return h('div.stack-v', field(tx(o.label), input), o.help && h('p.note', tx(o.help)));
}

/** Optionen eines Spiels als Bedienelemente. values wird direkt geändert. */
/** Hausregeln als Formular. Regeln mit "group" stehen unter einer Überschrift, solche mit "needs" erscheinen erst, wenn die andere Regel gilt. */
export function optionControls(manifest, values, onchange = () => {}, pick = () => true, tight = false) {
  const box = h('div.stack-v.rules-form'); const rows = []; let group = null; let head = null; const list = (manifest.options || []).filter(pick);
  const folded = tight ? list.length > 6 : list.length > 14 && new Set(list.map((o) => o.group && tx(o.group))).size > 2;   // viele Regeln: Jede Gruppe klappt für sich auf. tight: schon bei wenigen, was keine Gruppe hat, bleibt offen stehen (Patiencen)
  const show = () => {
    for (const r of rows) r.el.hidden = !optionOpen(r.o, values);
    for (const r of rows) if (r.head) { const mine = rows.filter((x) => x.group === r.group && !x.el.hidden); (r.fold || r.head).hidden = !mine.length; if (r.fold) { const n = mine.filter((x) => values[x.o.id] !== x.o.default).length; r.count.textContent = n ? tr(`${n} geändert`, `${n} changed`) : String(mine.length); r.count.classList.toggle('gold', !!n); } }
  };
  const control = (o) => (o.type === 'toggle'
    ? toggle(tx(o.label), values[o.id], (v) => { values[o.id] = v; changed(); }, o.help && tx(o.help))
    : o.type === 'number' ? numberOption(o, values, changed) : h('div.stack-v', field(tx(o.label), chips(o.choices.map((c) => ({ value: c.value, label: tx(c.label) })), values[o.id], (v) => { values[o.id] = v; changed(); }, tx(o.label))), o.help && h('p.note', tx(o.help))));
  const changed = () => { show(); onchange(); };
  let into = box; let fold = null; let count = null;
  for (const o of list) {
    const g = o.group ? tx(o.group) : null; const first = g !== group; head = g && first ? h('h3.section-t', g) : null; group = g; const el = h('div', control(o));
    if (first) { into = box; fold = null; if (head && folded) { count = h('span.tag'); into = h('div.stack-v'); fold = h('details.rule-group', h('summary', head, count), into); box.append(fold); } else if (head) box.append(head); }
    rows.push({ o, el, head, group: g, fold: head && fold, count }); into.append(el);
  }
  show(); return [box];
}

/** Kleine Karte als Bild (für Vorschauen). */
export function miniCard(face, set, cls = 'mini') { return h(`div.${cls}`, { style: packs.faceStyle(face, set) }); }

export function coinRow(amount, text) {
  const c = packs.coinsFor(amount).slice(0, 1)[0] || packs.coinsFor(1)[0];
  return h('span.coins', h('img', { src: c.url, alt: '' }), text ?? String(amount));
}
export const currency = () => tx(packs.coinSet().manifest.currency || { de: 'Taler', en: 'talers' });

export const errorText = (e) => (e?.text ? tx(e.text) : ({
  'no-server': tr('Hier ist noch kein Spielserver eingerichtet.', 'No game server has been set up here yet.'),
  offline: tr('Der Server ist gerade nicht erreichbar. Prüfe deine Verbindung und versuch es noch einmal.', 'The server cannot be reached right now. Check your connection and try again.'),
}[e?.code] || tr('Das hat nicht geklappt. Versuch es noch einmal.', 'That did not work. Please try again.')));
