/* Tagesaufgabe: Kalenderblatt auf der Startseite, Kalender mit Stempeln, Weitersagen. Die Regeln dazu stehen in ../tag.js. */
import { h, fill } from '../dom.js';
import { tr, tx, num, locale } from '../i18n.js';
import { settings, saves } from '../store.js';
import * as packs from '../packs.js';
import { deviations, cleanOptions, teamsOf } from '../../core/runtime.js';
import { FIRST, KINDS, AIMS, PLAN, task, crewOf, dayKey, dateOf, shiftDay, log, entry, streak, stamp, tally, slotOf } from '../tag.js';
import { btn, sheet, toast, ruleWord } from './common.js';

const say = (key, how) => dateOf(key).toLocaleDateString(locale(), how);
/** Mo bis So für den Kalenderkopf: zwei Buchstaben, wenn das die Tage unterscheidet, sonst die kurze Form (Indonesisch: Sen, Sel) oder der eine Buchstabe (Arabisch, dort beginnt jeder Tag mit demselben Artikel). */
const weekdays = () => {
  const form = (weekday) => Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i, 12).toLocaleDateString(locale(), { weekday })); const short = form('short'); const two = short.map((d) => d.slice(0, 2));
  return new Set(two).size === 7 ? two : short.every((d) => d.length < 4) ? short : form('narrow');
};
export const longDate = (key) => say(key, { weekday: 'long', day: 'numeric', month: 'long' });
const days = (n) => tr(`${n} ${n === 1 ? 'Tag' : 'Tage'}`, `${n} ${n === 1 ? 'day' : 'days'}`);

/** Figuren mit mittlerer Stärke, nur mitgelieferte: So sitzen bei allen dieselben am Tisch. */
const pool = () => packs.characters().filter((c) => c.level === 2 && !c.imported);
export function seatsOf(t) {
  const all = pool(); return [{ kind: 'human' }, ...crewOf(t.key, t.players, all.map((c) => c.key)).map((key) => { const c = all.find((x) => x.key === key); return { kind: 'ai', key, name: tx(c.name), level: c.level, pack: c.pack }; })];
}
const running = (t) => { const s = saves.get(slotOf(t.key, t.kind)); return !!s && s.version === packs.game(t.game)?.manifest.version; };
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} ${tr('und', 'and')} ${names.at(-1)}` : names[0]);
/** „gegen Fiete und Mau“, bei festen Partnern „mit Erna gegen Fiete und Mau“ */
function against(t) {
  const names = seatsOf(t).map((s) => { const c = s.key && packs.character(s.key); return c?.short ? tx(c.short) : s.name; }); const teams = teamsOf(packs.game(t.game).manifest, t.players, t.options); const side = (own) => names.filter((_, i) => i && (teams && teams[i] === teams[0]) === own);
  return teams && side(true).length ? `${tr('mit', 'with')} ${list(side(true))} ${tr('gegen', 'against')} ${list(side(false))}` : `${tr('gegen', 'against')} ${list(names.slice(1))}`;
}
/** „3 Runden gegen Fiete und Mau“ oder „Patience, Freie Zellen: 3“ */
export function lineOf(t) {
  const m = packs.game(t.game).manifest; const rules = deviations(m, cleanOptions(m, t.options)).filter((d) => d.id !== 'schluss' && d.id !== 'leben').map(ruleWord); const head = t.kind === 'solo' ? tr('Patience', 'Solo game') : `${t.rounds > 1 ? tr(`${t.rounds} Runden`, `${t.rounds} rounds`) : tr('Eine Runde', 'One round')} ${against(t)}`;
  return [head, ...rules].join(', ');
}
const goalOf = (t) => t.aim && tr(`Ziel: ${AIMS[t.aim].de}`, `Goal: ${AIMS[t.aim].en}`);
const featOf = (t) => t.extra && packs.game(t.game).manifest.feats?.find((f) => f.id === t.extra);
const plus = (on) => (on ? h('img.pix.plus', { src: 'assets/seals/zusatz-klein.png', alt: '' }) : h('i.plus'));
const tried = (e) => tr(`${e.tries}. Versuch`, `try ${e.tries}`);
const tasksOf = (key) => KINDS.map((kind) => task(key, kind)).filter((t) => packs.game(t.game));

/** Ein Knopf je Aufgabe: offen, angefangen oder geschafft. */
function taskRow(app, t, close = () => {}) {
  const e = entry(t.key, t.kind); const on = running(t); const name = tx(packs.game(t.game).manifest.name);
  const goal = goalOf(t); const bonus = featOf(t); const bonusText = bonus && tr(`Zusatz: ${tx(bonus.text)}`, `Bonus: ${tx(bonus.text)}`);
  const state = e?.done ? tried(e) : on ? tr('Weiter', 'Continue') : tr('Spielen', 'Play');
  return h(`button.task${e?.done ? '.done' : ''}`, { type: 'button', 'aria-label': `${name}, ${lineOf(t)}, ${goal ? `${goal}, ` : ''}${bonus ? `${bonusText}${e?.extra ? ` ${tr('Geschafft', 'Done')}` : ''} ` : ''}${e?.done ? `${tr('geschafft', 'done')}, ` : ''}${state}`, onclick: () => { close(); app.playDaily(t.key, t.kind); } }, h(`i.stamp${e?.done ? '' : '.none'}`, e?.done && { style: { backgroundImage: `url("assets/seals/${e.late ? 'blau' : 'rot'}-klein.png")` } }), h('span.what', h('b', name), h('small', lineOf(t)), goal && h('small.goal', goal), bonus && h(`small.bonus${e?.extra ? '.got' : ''}`, plus(e?.extra), h('span', bonusText))), h('span.go', state));
}

/** Kalenderblatt mit den Aufgaben von heute für die Startseite. */
export function todayBox(app) {
  const key = dayKey(); const n = streak(key);
  const leaf = h('button.leaf', { type: 'button', 'aria-label': tr(`Kalender öffnen, heute ist ${longDate(key)}`, `Open the calendar, today is ${longDate(key)}`), onclick: () => openCalendar(app) }, h('span.mon', say(key, { month: 'short' }).replace('.', '')), h('b', String(dateOf(key).getDate())), h('span.dow', say(key, { weekday: 'short' }).replace('.', '')), stamp(key) && h('img.pix', { src: `assets/seals/${stamp(key)}.png`, alt: '' }));
  return h('section.today', { 'aria-label': tr('Tagesaufgabe', 'Daily challenge') }, leaf, h('div.tasks', h('div.row.between', h('h2', tr('Tagesaufgabe', 'Daily challenge')), n > 0 && h('span.serie', tr(`${n} in Folge`, `${n} in a row`))), tasksOf(key).map((t) => taskRow(app, t))));
}

/* ------------------------------------------------------------ Kalender */
export function openCalendar(app, at = dayKey()) {
  const today = dayKey(); let key = at > today || at < FIRST ? today : at; let month = key.slice(0, 7); const s = sheet(tr('Tagesaufgaben', 'Daily challenges')); const box = h('div.stack-v.cal'); s.body.append(box);
  const step = (n) => { const d = dateOf(`${month}-01`); d.setMonth(d.getMonth() + n); month = dayKey(d).slice(0, 7); draw(); };
  const draw = () => {
    const all = log(); const first = `${month}-01`; const lead = (dateOf(first).getDay() + 6) % 7; const cells = Array.from({ length: lead }, () => h('span')); const len = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate(); const sum = tally(all); const now = streak(today, all);
    for (let i = 0; i < len; i++) {
      const k = shiftDay(first, i); const mark = stamp(k, all); const open = k >= FIRST && k <= today; const what = { stern: tr('beide geschafft', 'both done'), rot: tr('eine geschafft', 'one done'), blau: tr('nachgeholt', 'caught up') }[mark];
      cells.push(h(`button.day${k === today ? '.now' : ''}`, { type: 'button', disabled: !open, 'aria-pressed': String(k === key), 'aria-label': `${longDate(k)}${what ? `, ${what}` : ''}${all[k]?.tisch?.extra ? tr(', mit Zusatzaufgabe', ', with bonus') : ''}`, onclick: () => { key = k; draw(); } }, h('span', String(i + 1)), mark && h('img.pix', { src: `assets/seals/${mark}-klein.png`, alt: '' }), all[k]?.tisch?.extra && plus(true)));
    }
    const list = tasksOf(key); const done = list.filter((t) => entry(key, t.kind, all)?.done);
    fill(box, h('div.row.between.cal-head', btn('‹', () => step(-1), 'muted small', { disabled: month <= FIRST.slice(0, 7), 'aria-label': tr('Voriger Monat', 'Previous month') }), h('b', dateOf(first).toLocaleDateString(locale(), { month: 'long', year: 'numeric' })), btn('›', () => step(1), 'muted small', { disabled: month >= today.slice(0, 7), 'aria-label': tr('Nächster Monat', 'Next month') })),
      h('div.month', weekdays().map((d) => h('i', d)), cells),
      h('div.stack-v.day-tasks', h('h3.section-t', key === today ? tr(`Heute, ${longDate(key)}`, `Today, ${longDate(key)}`) : longDate(key)), list.map((t) => taskRow(app, t, () => s.close())), done.map((t) => { const e = entry(key, t.kind, all); return e.text && h('p.note', `${tx(packs.game(t.game).manifest.name)}: ${tx(e.text)}`); }), done.length > 0 && h('div', btn(tr('Ergebnis teilen', 'Share the result'), () => share(key), 'blue small'))),
      h('dl.cal-sum', [[tr('Serie', 'Streak'), days(now)], [tr('Längste Serie', 'Longest streak'), days(sum.best)], [tr('Geschafft', 'Completed'), num(sum.done)]].map(([a, b]) => h('div', h('dt', a), h('dd', b)))),
      h('p.note', tr('Jeden Tag gibt es eine Patience und eine Partie gegen die KI, für alle mit denselben Karten. Schaffst du eine davon am selben Tag, wächst deine Serie. Ältere Tage kannst du nachholen. Dafür gibt es einen blauen Stempel, für die Serie zählen sie nicht.', 'Every day there is one solitaire game and one game against the AI, with the same cards for everyone. Complete one of them on that day and your streak grows. You can catch up on older days. They get a blue stamp and do not count towards the streak.')),
      today >= PLAN && h('p.note', tr('An manchen Tagen gibt es bei der Partie eine Zusatzaufgabe. Dafür bekommst du einen kleinen violetten Stempel. Für den Tag und die Serie brauchst du sie nicht.', 'On some days the game comes with a bonus challenge. It earns you a small purple stamp. You do not need it for the day or the streak.')));
  };
  draw(); return s;
}

/* ------------------------------------------------------------ Weitersagen */
export function shareText(key) {
  const all = log(); const lines = tasksOf(key).map((t) => { const e = entry(key, t.kind, all); const name = tx(packs.game(t.game).manifest.name); return e?.done ? `${t.kind === 'solo' ? '♣' : '♥'} ${name}: ${tr('geschafft', 'done')}, ${tried(e)}${e.text ? ` (${tx(e.text)})` : ''}${e.extra ? tr(', mit Zusatzaufgabe', ', with the bonus') : ''}` : `${t.kind === 'solo' ? '♧' : '♡'} ${name}: ${tr('noch offen', 'still open')}`; });
  const n = key === dayKey() ? streak(key, all) : 0; return [tr(`Kartenkammer, Tagesaufgabe vom ${say(key, { day: 'numeric', month: 'numeric', year: 'numeric' })}`, `Kartenkammer, daily challenge of ${say(key, { day: 'numeric', month: 'long', year: 'numeric' })}`), ...lines, n > 1 && tr(`Serie: ${days(n)}`, `Streak: ${days(n)}`), `${new URL('.', document.baseURI).href}#tag`].filter(Boolean).join('\n');
}
/** Am Handy das Teilen-Menü, sonst die Zwischenablage. */
export async function share(key) {
  const text = shareText(key);
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast(tr('Kopiert. Füge den Text ein, wo du willst.', 'Copied. Paste the text wherever you like.')); } catch { const s = sheet(tr('Ergebnis teilen', 'Share the result')); const f = h('textarea.input', { rows: '7', readonly: true, 'aria-label': tr('Text zum Kopieren', 'Text to copy') }, text); s.body.append(f); f.select(); }
}

/** Zeile für die Abrechnung am Tisch. */
export function dayLine(daily, e) {
  const n = streak(); const late = daily.late;
  return h('div.v-news', h('img.pix', { src: `assets/seals/${e.done ? (late ? 'blau' : 'rot') : 'leer'}.png`, alt: '' }), h('div', h('b', e.done ? tr('Tagesaufgabe geschafft', 'Daily challenge done') : tr('Tagesaufgabe noch offen', 'Daily challenge still open')), h('small', e.done ? [tried(e), late ? tr('nachgeholt', 'caught up') : n > 0 && tr(`Serie: ${days(n)}`, `Streak: ${days(n)}`)].filter(Boolean).join(', ') : tr('Versuch es noch einmal. Die Karten bleiben gleich.', 'Try again. The cards stay the same.'))));
}
/** Für das Menü am Tisch: Was ist heute das Ziel, und was die Zusatzaufgabe? */
export function goalNote(daily) {
  const t = task(daily.key, daily.kind); const f = featOf(t); const got = entry(daily.key, daily.kind)?.extra;
  return h('div.goal-note', h('p', goalOf(t) || (t.kind === 'solo' ? tr('Ziel: Löse die Patience', 'Goal: solve the game') : tr('Ziel: Gewinne die Partie', 'Goal: win the game'))), f && h('p.bonus', plus(got), h('span', tr(`Zusatz: ${tx(f.text)}`, `Bonus: ${tx(f.text)}`))));
}
/** Zusatzaufgabe in der Abrechnung: gerade geschafft, oder am Ende der Partie noch offen. */
export function extraLine(daily, fresh, over = false) {
  const t = task(daily.key, daily.kind); const f = featOf(t); if (!f || (!fresh && !over)) return null; const got = entry(daily.key, daily.kind)?.extra; if (got && !fresh) return null;
  return h('div.v-news', h('img.pix', { src: `assets/seals/${got ? 'zusatz' : 'leer'}.png`, alt: '' }), h('div', h('b', got ? tr('Zusatzaufgabe geschafft', 'Bonus challenge done') : tr('Zusatzaufgabe noch offen', 'Bonus challenge still open')), h('small', tx(f.text))));
}
