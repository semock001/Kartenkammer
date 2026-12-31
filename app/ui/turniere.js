/* Turniere: Liste, Teilnehmer, Begegnungen, An- und Abmelden. Ansehen geht ohne Namen, mitspielen nicht. */
import { h, fill } from '../dom.js';
import { tr, tx, num, countryName } from '../i18n.js';
import { settings, read } from '../store.js';
import { shareBase } from '../net/backend.js';
import * as packs from '../packs.js';
import { btn, sheet, chips, toast, errorText, confirmSheet, ruleList, helpName } from './common.js';

const locale = () => (settings.lang === 'de' ? 'de-DE' : 'en-GB'); const MIN = 60000; const DAY = 1440 * MIN;
const day = (ms, how) => new Date(ms).toLocaleDateString(locale(), how);
export const clock = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
/** „So, 3. Januar, 19:00 Uhr“, immer in der Ortszeit des Geräts. */
export const moment = (ms) => tr(`${day(ms, { weekday: 'short', day: 'numeric', month: 'long' })}, ${clock(ms)} Uhr`, `${day(ms, { weekday: 'short', day: 'numeric', month: 'long' })}, ${clock(ms)}`);
/** „in 3 Tagen“, „vor 20 Minuten“ */
export function away(ms, now = Date.now()) {
  const d = ms - now; const a = Math.abs(d); const [n, unit] = a < 90 * MIN ? [Math.max(1, Math.round(a / MIN)), 'minute'] : a < 2 * DAY ? [Math.round(a / 60 / MIN), 'hour'] : [Math.round(a / DAY), 'day'];
  return new Intl.RelativeTimeFormat(locale(), { numeric: 'always' }).format(d < 0 ? -n : n, unit);
}

/** Öffentliche Daten ohne Anmeldung: dieselben Angaben, die der Server jedem über /api zeigt. */
export async function open(app, path) {
  const url = app.online.url || await app.online.resolve(); if (!url) throw Object.assign(new Error('no-server'), { code: 'no-server' });
  const u = new URL(path, new URL('.', url)); u.protocol = u.protocol === 'wss:' ? 'https:' : u.protocol === 'ws:' ? 'http:' : u.protocol;
  let r; try { r = await fetch(u, { cache: 'no-store' }); } catch { throw Object.assign(new Error('offline'), { code: 'offline' }); }
  if (!r.ok) throw Object.assign(new Error(String(r.status)), r.status === 404 ? { code: 'not-found', text: { de: 'Das gibt es hier nicht oder nicht mehr.', en: 'This does not exist here, or not any more.' } } : { code: 'offline' }); return r.json();
}
export const signedIn = (app) => app.online.state === 'online';
/** Verbindet still, wenn man schon einen Namen hat. Sonst sieht man als Gast zu. */
export async function quietly(app) { if (signedIn(app)) return true; if (!settings.online || !settings.name) return false; try { await app.online.connect(); return true; } catch { return false; } }

export const manifestOf = (id, app) => packs.game(id)?.manifest || app.online.games?.find((g) => g.id === id) || null;
const gameOf = (t, app) => tx(manifestOf(t.game, app)?.name || t.game);
const KIND = () => ({ swiss: tr('Schweizer System', 'Swiss system'), ko: tr('K.-o.-Turnier', 'Knockout'), all: tr('Jeder gegen jeden', 'Everyone plays everyone') });
const HOW = () => ({ swiss: tr('Alle spielen alle Durchgänge. Du triffst immer auf Leute, die etwa so gut dastehen wie du.', 'Everybody plays every leg. You always meet people who are doing about as well as you.'), ko: tr('Wer an seinem Tisch vorn liegt, kommt weiter. Die anderen sind raus.', 'Whoever is ahead at their table goes through. The others are out.'), all: tr('Du spielst gegen jeden einmal.', 'You play everybody once.') });
const REASON = () => ({ 'too-few': tr('Abgesagt, es waren zu wenige.', 'Called off, too few people.'), operator: tr('Abgesagt von der Turnierleitung.', 'Called off by the organiser.'), server: tr('Abgesagt, der Server war zu lange weg.', 'Called off, the server was away for too long.') });
export const lengthOf = (t) => (t.goal ? tr(`bis ${t.goal} Punkte`, `to ${t.goal} points`) : tr(`${t.rounds} ${t.rounds === 1 ? 'Runde' : 'Runden'}`, `${t.rounds} ${t.rounds === 1 ? 'round' : 'rounds'}`));
const legName = (t, leg) => (t.kind === 'ko' && leg === t.legs ? tr('Finale', 'Final') : t.kind === 'ko' && leg === t.legs - 1 && t.table === 2 ? tr('Halbfinale', 'Semi-finals') : tr(`${leg}. Durchgang`, `Leg ${leg}`));

const leaf = (ms) => h('span.leaf.small', { 'aria-hidden': 'true' }, h('span.mon', day(ms, { month: 'short' }).replace('.', '')), h('b', String(new Date(ms).getDate())), h('span.dow', day(ms, { weekday: 'short' }).replace('.', '')));
/** Ein Satz dazu, was gerade ist. */
function stateLine(t) {
  if (t.state === 'planned') return tr(`Anmeldung ab ${moment(t.opensAt)}`, `Sign-up opens ${moment(t.opensAt)}`);
  if (t.state === 'open') return `${tr(`Anmeldung bis ${moment(t.closesAt)}`, `Sign up by ${moment(t.closesAt)}`)}`;
  if (t.state === 'closed') return tr(`Das Feld steht. Beginn ${away(t.startsAt)}.`, `The field is set. Starts ${away(t.startsAt)}.`);
  if (t.state === 'checkin') return tr(`Einlass läuft. Beginn um ${clock(t.startsAt)} Uhr.`, `Check-in is open. Starts at ${clock(t.startsAt)}.`);
  if (t.state === 'running') return t.nextAt ? tr(`Pause. ${legName(t, t.leg + 1)} um ${clock(t.nextAt)} Uhr.`, `Break. ${legName(t, t.leg + 1)} at ${clock(t.nextAt)}.`) : tr(`Läuft: ${legName(t, t.leg)} von ${t.legs}`, `In progress: ${legName(t, t.leg)} of ${t.legs}`).replace(/(Finale|Final|Halbfinale|Semi-finals) (von|of) \d+$/, '$1');
  if (t.state === 'done') return t.winner ? tr(`Gewonnen hat ${t.winner.name}`, `Won by ${t.winner.name}`) : tr('Beendet', 'Finished');
  return REASON()[t.reason] || tr('Abgesagt', 'Called off');
}
const MINE = () => ({ in: [tr('angemeldet', 'signed up'), 'green'], waiting: [tr('Warteliste', 'waiting list'), 'gold'], here: [tr('dabei', 'playing'), 'green'], out: [tr('ausgeschieden', 'out'), 'muted'], absent: [tr('nicht angetreten', 'did not show up'), 'muted'] });
const myTag = (t) => { const m = t.me && MINE()[t.me.state]; return m && h(`span.tag.${m[1]}`, t.state === 'done' && t.me.place ? tr(`Platz ${t.me.place}`, `rank ${t.me.place}`) : m[0]); };

function row(app, t, onclick) {
  return h(`button.event${t.state === 'cancelled' ? '.off' : ''}`, { type: 'button', onclick }, leaf(t.startsAt), h('span.what', h('b', tx(t.name)), h('span', `${gameOf(t, app)}, ${KIND()[t.kind]}`), h('small', stateLine(t)), h('span.row.tags', myTag(t), ['open', 'closed', 'checkin'].includes(t.state) && h('span.tag', tr(`${t.entered} von ${t.max} Plätzen`, `${t.entered} of ${t.max} places`), t.waiting > 0 && tr(`, ${t.waiting} warten`, `, ${t.waiting} waiting`)))));
}

/** Die Turnierseite im Online-Fenster. Liefert { el, stop }. */
export function tournamentPane(app, { game = '' } = {}) {
  const b = app.online; let past = false; let list = null; let run = 0; const box = h('div.stack-v'); const el = h('div.stack-v', { style: { gap: '14px' } }, chips([{ value: false, label: tr('Kommende', 'Upcoming') }, { value: true, label: tr('Vergangene', 'Past') }], past, (v) => { past = v; load(); }, tr('Zeitraum', 'Period')), box);
  const draw = () => {
    const show = list.filter((t) => !game || t.game === game); const other = list.length - show.length;
    const groups = past ? [['', show]] : [[tr('Läuft gerade', 'In progress'), show.filter((t) => ['running', 'checkin'].includes(t.state))], [tr('Jetzt anmelden', 'Sign up now'), show.filter((t) => t.state === 'open')], [tr('Bald', 'Soon'), show.filter((t) => ['closed', 'planned'].includes(t.state))], [tr('Gerade vorbei', 'Just finished'), show.filter((t) => ['done', 'cancelled'].includes(t.state))]];
    fill(box, ...groups.filter(([, l]) => l.length).map(([name, l]) => h('section.stack-v', name && h('h3.section-t', name), l.map((t) => row(app, t, () => openTournament(app, t.id))))),
      !show.length && h('div.empty', h('p', past ? tr('Hier stehen später die beendeten Turniere mit allen Ergebnissen.', 'Finished tournaments will be listed here with all results.') : game ? tr('Für dieses Spiel ist gerade kein Turnier angesetzt.', 'No tournament is scheduled for this game right now.') : tr('Gerade ist kein Turnier angesetzt. Der Betreiber dieses Servers legt die Termine fest.', 'No tournament is scheduled right now. The operator of this server sets the dates.'))),
      other > 0 && h('div', btn(tr('Turniere in anderen Spielen zeigen', 'Show tournaments in other games'), () => { game = ''; draw(); }, 'muted small')));
  };
  const load = async () => {
    const mine = ++run; fill(box, h('p.note', tr('Lade …', 'Loading …')));
    try { const on = await quietly(app); const r = on ? await b.tournaments({ past }) : await open(app, `api/turniere${past ? '?vergangen=1' : ''}`); if (mine !== run) return; list = r.list; draw(); if (on && !past) b.watchTournaments(); } catch (e) { if (mine === run) fill(box, h('div.empty', h('p', errorText(e)), btn(tr('Noch einmal versuchen', 'Try again'), load, 'small'))); }
  };
  const off = b.on('tournaments', (m) => { if (!past && el.isConnected) { list = m.list; draw(); } }); load();
  return { el, stop() { off(); if (signedIn(app)) b.unwatchTournaments(); } };
}

/* ------------------------------------------------------------ Ein Turnier */
/** Termin für den Kalender auf dem Handy oder Rechner. */
function calendarFile(app, t) {
  const z = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, ''); const clean = (x) => String(x).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kartenkammer//Turniere//DE', 'BEGIN:VEVENT', `UID:${t.id}@kartenkammer`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(t.startsAt)}`, `DTEND:${z(t.startsAt + 2 * 3600e3)}`, `SUMMARY:${clean(tx(t.name))}`, `DESCRIPTION:${clean(tr(`Kartenkammer-Turnier. Einlass ab ${clock(t.checkinAt)} Uhr, bitte einchecken.`, `Kartenkammer tournament. Check-in opens at ${clock(t.checkinAt)}, please check in.`))}`, `URL:${linkOf(app, t.id)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT30M', `DESCRIPTION:${clean(tx(t.name))}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/calendar' })), download: `Turnier ${tx(t.name)}.ics`.replace(/[^\p{L}\p{N} ._-]/gu, '') }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const linkOf = (app, id) => `${shareBase(app.online)}#turnier=${id}`;
export async function shareLink(title, url) { try { if (navigator.share) await navigator.share({ title: 'Kartenkammer', text: title, url }); else { await navigator.clipboard.writeText(url); toast(tr('Link kopiert.', 'Link copied.')); } } catch { /* abgebrochen */ } }

/** Name mit Bild, wie in der Bestenliste. */
export const person = (e, app, same = false) => h('div.row.who', e.deleted ? h('span.portrait.none') : h('img.portrait', { src: packs.avatarUrl(e.avatar), alt: '' }), h('span', e.deleted ? tr('Gelöscht', 'Deleted') : e.name, same && e.tag && h('span.note', ` #${e.tag}`)), e.country && h('span.tag', { title: countryName(e.country) }, e.country));
export const twins = (list) => { const n = new Map(); for (const e of list) { const k = (e.name || '').toLowerCase(); n.set(k, (n.get(k) || 0) + 1); } return (e) => n.get((e.name || '').toLowerCase()) > 1; };
export const points = (n) => (n == null ? '' : num(Math.round(n * 10) / 10));

export async function openTournament(app, id) {
  const b = app.online; let t = null; let tab = null; let leg = null; const s = sheet(tr('Turnier', 'Tournament'), { wide: true, onclose: () => { off(); clearInterval(tick); if (signedIn(app)) b.unwatchTournament(); } }); const box = h('div.stack-v', { style: { gap: '16px' } }); s.body.append(box); fill(box, h('p.note', tr('Lade …', 'Loading …')));
  const off = b.on('tournament', (m) => { if (m.tournament.id === id && s.el.isConnected) { t = m.tournament; draw(); } }); const tick = setInterval(() => { if (t && ['open', 'closed', 'checkin', 'running'].includes(t.state)) sayTime(); }, 20000);
  const act = async (name, ok) => { try { const { ensureOnline } = await import('./online.js'); if (!await ensureOnline(app)) return; const r = await b[name](id); t = r.tournament; if (ok) toast(ok(t)); draw(); b.watchTournament(id).catch(() => {}); } catch (e) { toast(errorText(e), true); load(); } };
  const join = async () => { if (!await confirmSheet(tr('Zum Turnier anmelden?', 'Sign up for the tournament?'), tr(`${tx(t.name)} beginnt am ${moment(t.startsAt)}. Sei ab ${clock(t.checkinAt)} Uhr da und checke ein, sonst verfällt dein Platz. Dein Name, dein Avatar und deine Ergebnisse stehen öffentlich in der Teilnehmerliste.`, `${tx(t.name)} starts on ${moment(t.startsAt)}. Be here from ${clock(t.checkinAt)} and check in, or you lose your place. Your name, avatar and results are shown publicly in the list of players.`), tr('Anmelden', 'Sign up'), 'gold')) return; act('joinTournament', (x) => (x.me?.state === 'waiting' ? tr('Du stehst auf der Warteliste.', 'You are on the waiting list.') : tr('Du bist dabei!', 'You are in!'))); };
  const leave = async () => { const live = t.state === 'running'; if (await confirmSheet(live ? tr('Aus dem Turnier aussteigen?', 'Drop out of the tournament?') : tr('Vom Turnier abmelden?', 'Withdraw from the tournament?'), live ? tr('Du kannst dann nicht mehr zurück. Deine Ergebnisse bis hierhin bleiben stehen.', 'You cannot come back after that. Your results so far stay.') : tr('Dein Platz wird frei.', 'Your place becomes free.'), live ? tr('Aussteigen', 'Drop out') : tr('Abmelden', 'Withdraw'))) act('leaveTournament'); };
  /** Was ist jetzt für mich zu tun? */
  const todo = () => {
    const me = t.me?.state; const own = t.schedule?.flatMap((l) => l.matches).find((m) => m.you && m.state === 'waiting' && m.lobbyId);
    if (own) return [tr(`Dein Tisch steht bereit: Tisch ${own.table}.`, `Your table is ready: table ${own.table}.`), btn(tr('Hinsetzen', 'Take your seat'), async () => { try { await b.joinLobby({ id: own.lobbyId }); } catch (e) { toast(errorText(e), true); } }, 'gold big')];
    if (t.state === 'open') return me ? [me === 'waiting' ? tr('Du stehst auf der Warteliste und rückst nach, sobald jemand absagt.', 'You are on the waiting list and move up as soon as somebody withdraws.') : tr(`Du bist angemeldet. Einlass am ${moment(t.checkinAt)}.`, `You are signed up. Check-in opens ${moment(t.checkinAt)}.`), btn(tr('Abmelden', 'Withdraw'), leave, 'muted')] : [t.entered >= t.max ? tr('Alle Plätze sind vergeben. Du kommst auf die Warteliste.', 'All places are taken. You will go on the waiting list.') : tr(`Noch ${t.max - t.entered} freie Plätze.`, `${t.max - t.entered} places left.`), btn(t.entered >= t.max ? tr('Auf die Warteliste', 'Join the waiting list') : tr('Anmelden', 'Sign up'), join, 'gold big')];
    if (t.state === 'closed' && me === 'in') return [tr(`Du bist dabei. Einlass ab ${clock(t.checkinAt)} Uhr, bitte einchecken.`, `You are in. Check-in opens at ${clock(t.checkinAt)}.`), btn(tr('Abmelden', 'Withdraw'), leave, 'muted')];
    if (t.state === 'checkin' && me === 'in') return [tr('Check ein, damit wir wissen, dass du da bist.', 'Check in so that we know you are here.'), btn(tr('Einchecken', 'Check in'), () => act('checkinTournament', () => tr('Du bist da. Lass die App offen, dann wirst du an deinen Tisch gesetzt.', 'You are here. Keep the app open and you will be seated at your table.')), 'gold big')];
    if (t.state === 'checkin' && me === 'here') return [tr('Du bist eingecheckt. Lass die App offen, dann wirst du an deinen Tisch gesetzt.', 'You are checked in. Keep the app open and you will be seated at your table.'), btn(tr('Abmelden', 'Withdraw'), leave, 'muted')];
    if (t.state === 'running' && me === 'absent' && t.kind === 'swiss' && t.leg === 1) return [tr('Das Turnier läuft schon. Zum zweiten Durchgang kannst du noch dazukommen.', 'The tournament has started. You can still join for the second leg.'), btn(tr('Noch einsteigen', 'Join late'), () => act('checkinTournament'), 'gold big')];
    if (t.state === 'running' && me === 'here') return [t.nextAt ? tr(`Kurze Pause. Weiter geht es um ${clock(t.nextAt)} Uhr, du wirst von selbst an deinen Tisch gesetzt.`, `Short break. It goes on at ${clock(t.nextAt)}, you will be seated automatically.`) : tr('Du bist im Turnier. Sobald alle Tische fertig sind, geht es weiter.', 'You are in the tournament. It goes on as soon as all tables are done.'), btn(tr('Aussteigen', 'Drop out'), leave, 'muted')];
    return null;
  };
  const time = h('p.lead'); const sayTime = () => { time.textContent = `${stateLine(t)}${t.state === 'open' ? ` (${away(t.closesAt)})` : ''}`; };
  const people = () => {
    const same = twins(t.entries); const before = ['planned', 'open', 'closed', 'checkin'].includes(t.state); if (!t.entries.length) return h('div.empty', h('p', tr('Noch niemand. Sei der oder die Erste.', 'Nobody yet. Be the first.')));
    return h('div', { style: { overflowX: 'auto' } }, h('table.board-t', h('thead', h('tr', h('th.l', before ? 'Nr.' : tr('Platz', 'Rank')), h('th.l', 'Name'), before ? h('th', '') : [h('th', { title: tr('Für jeden Gegner, den du am Tisch schlägst, 2 Punkte, bei Gleichstand 1', '2 points for every opponent you beat at your table, 1 for a tie') }, tr('Punkte', 'Points')), h('th', tr('Spiele', 'Games'))])), h('tbody', t.entries.map((e, i) => h(`tr${e.you ? '.you' : ''}`, h('td.l', String(before ? i + 1 : e.place ?? '–')), h('td.l', person(e, app, same(e))), before ? h('td', e.state === 'waiting' ? tr('Warteliste', 'waiting') : e.state === 'here' ? tr('ist da', 'is here') : '') : [h('td.big', points(e.points)), h('td', e.state === 'absent' ? '–' : String(e.played))])))));
  };
  const match = (m, by, same) => {
    const best = m.placement && Math.min(...m.placement); const how = { waiting: tr('wartet auf alle', 'waiting for everyone'), playing: tr('läuft', 'in progress'), bye: tr('Freilos', 'bye') }[m.state];
    return h(`div.match${m.you ? '.you' : ''}`, h('div.row.between.note', h('span', m.state === 'bye' ? '' : tr(`Tisch ${m.table}`, `Table ${m.table}`)), how && h('span', how)), h('ul', m.seats.map((x, i) => { const e = by.get(x.nr); const won = m.placement && m.placement[i] === best; return h(`li${won ? '.won' : ''}`, h('span', x.ai ? `${tx(x.ai)} (${tr('KI', 'AI')})` : e ? `${e.deleted ? tr('Gelöscht', 'Deleted') : e.name}${same(e) ? ` #${e.tag}` : ''}` : '?', x.gone && h('small', ` ${x.gone === 'absent' ? tr('nicht da', 'not there') : tr('gegangen', 'left')}`)), m.points && h('b', points(m.points[i])), m.score && h('i', { title: tr('Turnierpunkte', 'Tournament points') }, `+${m.score[i]}`)); })));
  };
  const matches = () => {
    if (!t.schedule?.length) return h('div.empty', h('p', tr('Die Tische werden bei Beginn ausgelost.', 'The tables are drawn when the tournament starts.')));
    const at = t.schedule.some((l) => l.leg === leg) ? leg : t.schedule.at(-1).leg; const l = t.schedule.find((x) => x.leg === at); const by = new Map(t.entries.map((e) => [e.nr, e])); const same = twins(t.entries); const list = l.matches.slice().sort((x, y) => (y.you ? 1 : 0) - (x.you ? 1 : 0));
    return h('div.stack-v', t.schedule.length > 1 && chips(t.schedule.map((x) => ({ value: x.leg, label: legName(t, x.leg) })), at, (v) => { leg = v; draw(); }, tr('Durchgang', 'Leg')), h('p.note', `${legName(t, at)}, ${tr(`${clock(l.startsAt)} Uhr`, clock(l.startsAt))}`), h('div.matches', list.map((m) => match(m, by, same))));
  };
  const draw = () => {
    const m = manifestOf(t.game, app); const mine = todo(); tab ||= ['running', 'done'].includes(t.state) && t.schedule?.length ? (t.state === 'running' ? 'matches' : 'people') : 'people'; sayTime(); const y = s.body.scrollTop; const late = ['running', 'done'].includes(t.state);
    const facts = h('dl.facts-l', [[tr('Ablauf', 'Format'), `${KIND()[t.kind]}, ${tr(`${t.legs} ${t.legs === 1 ? 'Durchgang' : 'Durchgänge'}`, `${t.legs} ${t.legs === 1 ? 'leg' : 'legs'}`)}. ${HOW()[t.kind]}`], [tr('Tische', 'Tables'), tr(`${t.table} Plätze, ${lengthOf(t)} je Begegnung`, `${t.table} seats, ${lengthOf(t)} per match`)], [tr('Plätze', 'Places'), tr(`${t.entered} von ${t.max}, mindestens ${t.min}`, `${t.entered} of ${t.max}, at least ${t.min}`)], [tr('Anmeldeschluss', 'Sign-up closes'), moment(t.closesAt)], [tr('Spielhilfe', 'Game help'), t.help === 'frei' ? tr('wählt jeder selbst', 'everyone chooses') : tr(`${helpName(t.help)}, für alle gleich`, `${helpName(t.help)}, the same for everyone`)]].map(([a, c]) => h('div', h('dt', a), h('dd', c))));
    const rules = m?.options?.length > 0 && ruleList(m, { ...Object.fromEntries(m.options.map((o) => [o.id, o.default])), ...t.options });
    fill(box, h('div.event-head', leaf(t.startsAt), h('div', h('h3', tx(t.name)), h('p', `${gameOf(t, app)}, ${moment(t.startsAt)}`), time)), t.text && h('p', tx(t.text)), t.reasonText && h('p', typeof t.reasonText === 'string' ? t.reasonText : tx(t.reasonText)),
      mine && h('div.todo', h('p', mine[0]), mine[1]),
      !late && facts, !late && rules,
      chips([{ value: 'people', label: ['running', 'done'].includes(t.state) ? tr('Rangliste', 'Standings') : tr('Teilnehmer', 'Players') }, { value: 'matches', label: tr('Begegnungen', 'Matches') }], tab, (v) => { tab = v; draw(); }, tr('Ansicht', 'View')), tab === 'people' ? people() : matches(),
      tab === 'people' && ['running', 'done'].includes(t.state) && h('p.note', tr('Für jeden Gegner, den du an deinem Tisch schlägst, gibt es 2 Punkte, bei Gleichstand 1. Danach zählen die Spielpunkte.', 'You get 2 points for every opponent you beat at your table, 1 for a tie. After that the game points count.')),
      late && h('h3.section-t', tr('So läuft das Turnier', 'How the tournament works')), late && facts, late && rules);
    s.body.scrollTop = y; s.footer(...[['open', 'closed'].includes(t.state) && t.me && btn(tr('In den Kalender', 'Add to calendar'), () => calendarFile(app, t), 'blue'), btn(tr('Link teilen', 'Share link'), () => shareLink(tx(t.name), linkOf(app, id)), 'muted')].filter(Boolean));
  };
  const load = async () => { try { const r = await quietly(app) ? await b.watchTournament(id) : await open(app, `api/turniere/${encodeURIComponent(id)}`); t = r.tournament || r; if (s.el.isConnected) draw(); } catch (e) { fill(box, h('div.empty', h('p', errorText(e)), btn(tr('Noch einmal versuchen', 'Try again'), load, 'small'))); } };
  await load(); return s;
}

/** Eigene Turniere der nächsten Tage für die Startseite. Vorbei ist eins, wenn es vor sechs Stunden begonnen hat und der Server nichts Neues sagt. */
export const mine = (now = Date.now()) => read('turniere', []).filter((t) => t.startsAt > now - 6 * 3600e3 && t.startsAt < now + 14 * DAY);
export function reminder(app) {
  const list = mine(); if (!list.length) return null; const t = list[0]; const soon = t.checkinAt <= Date.now();
  return h(`button.cup-line${soon ? '.now' : ''}`, { type: 'button', onclick: () => openTournament(app, t.id) }, h('b', tx(t.name)), h('span', t.startsAt <= Date.now() ? tr('läuft gerade', 'in progress') : soon ? tr(`Einlass läuft, Beginn um ${clock(t.startsAt)} Uhr`, `check-in is open, starts at ${clock(t.startsAt)}`) : moment(t.startsAt)), list.length > 1 && h('small', list.length > 2 ? tr(`und ${list.length - 1} weitere`, `and ${list.length - 1} more`) : tr('und noch eins', 'and one more')));
}

/* ------------------------------------------------------------ Nachrichten während man etwas anderes macht */
/** Was der Server gemeldeten Spielern zuruft. */
export function tournamentNote(app, m) {
  const name = tx(m.name); const show = (title, text, yes) => { const s = sheet(title); s.body.append(h('p', text)); s.footer(btn(tr('Später', 'Later'), () => s.close(), 'muted'), btn(yes || tr('Zum Turnier', 'Go to the tournament'), () => { s.close(); openTournament(app, m.id); }, 'gold')); };
  if (m.code === 'checkin') show(tr('Einlass', 'Check-in'), tr(`${name} beginnt um ${clock(m.startsAt)} Uhr. Check jetzt ein, damit dein Platz nicht verfällt.`, `${name} starts at ${clock(m.startsAt)}. Check in now so that you keep your place.`), tr('Einchecken', 'Check in'));
  else if (m.code === 'cancelled') toast(`${name}: ${m.reasonText ? tx(m.reasonText) : REASON()[m.reason] || tr('Abgesagt.', 'Called off.')}`, true);
  else if (m.code === 'moved-up') toast(tr(`${name}: Du bist nachgerückt und spielst mit!`, `${name}: You moved up and are playing!`));
  else if (m.code === 'leg') toast(tr(`${name}: Der ${m.leg}. Durchgang beginnt um ${clock(m.at)} Uhr.`, `${name}: Leg ${m.leg} starts at ${clock(m.at)}.`));
  else if (m.code === 'done') { app.won(...(m.place === 1 ? ['turnier', 'turniersieg'] : ['turnier'])); show(tr('Turnier beendet', 'Tournament finished'), m.place === 1 ? tr(`Du hast ${name} gewonnen. Glückwunsch!`, `You won ${name}. Congratulations!`) : m.place ? tr(`${name} ist vorbei. Du bist auf Platz ${m.place}.`, `${name} is over. You finished in place ${m.place}.`) : tr(`${name} ist vorbei.`, `${name} is over.`), tr('Ergebnisse', 'Results')); }
}
