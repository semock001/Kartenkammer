/* Online: anmelden, Lobbys ansehen, erstellen, beitreten, Warteraum. */
import { h, fill } from '../dom.js';
import { tr, tx, countryName } from '../i18n.js';
import { settings, setSetting } from '../store.js';
import { cleanOptions, defaultOptions, playerCounts, usualPlayers } from '../../core/runtime.js';
import * as packs from '../packs.js';
import { theme } from '../backdrop.js';
import { play } from '../audio.js';
import { shareBase } from '../net/backend.js';
import { btn, sheet, chips, field, toggle, toast, errorText, optionControls, rulesDrawer, levelMark, confirmSheet, helpField, helpName, ruleTags, ruleList } from './common.js';
import { emptyFilter, filterCount, fits, gameSelect, openFilter } from './tischsuche.js';
import { profileForm, openSettings } from './settings.js';
import { pickOpponent, roundsField } from './setup.js';
import { chatParts } from './chat.js';
import { chatButton, openSaal } from './saal.js';
import { nearbySign, hostLeaves } from './nearby.js';
import { tournamentPane, openTournament, clock } from './turniere.js';
import { circlePane, openCircle } from './runden.js';

/** „3 Runden“ oder „bis 7 Punkte“ */
const lengthText = (l) => (l.goal ? tr(`bis ${l.goal} Punkte`, `to ${l.goal} points`) : l.rounds >= 99 ? tr('ohne feste Rundenzahl', 'no fixed number of rounds') : tr(`${l.rounds} ${l.rounds === 1 ? 'Runde' : 'Runden'}`, `${l.rounds} ${l.rounds === 1 ? 'round' : 'rounds'}`));

function noServer(app) {
  const s = sheet(tr('Noch kein Spielserver', 'No game server yet'));
  s.body.append(h('p', tr('Für Online-Tische und die weltweite Bestenliste braucht die Kartenkammer einen Spielserver. Unter dieser Adresse ist noch keiner eingerichtet.', 'Online tables and the worldwide high scores need a game server. None has been set up at this address yet.')), h('p', tr('Kennst du einen? Dann trag seine Adresse in den Einstellungen ein. Gegen den Computer kannst du sofort spielen.', 'Know one? Enter its address in the settings. You can play against the computer right away.')));
  s.footer(btn(tr('Einstellungen', 'Settings'), () => { s.close(); openSettings(app); }, 'muted'), btn(tr('Verstanden', 'Got it'), () => s.close(), 'gold'));
}

/** Patiencen spielt man allein, sie gehören nicht an einen Online-Tisch. */
export const together = (games) => games.filter((g) => playerCounts(g).some((n) => n > 1));

/** Sorgt für Name und Verbindung. Gibt true zurück, wenn man online ist. */
export async function ensureOnline(app) {
  if (!await app.online.available()) { noServer(app); return false; }
  if (!settings.online || !settings.name) {
    const ok = await new Promise((resolve) => {
      let answer = false; const s = sheet(tr('Wie heißt du am Tisch?', 'What is your name at the table?'), { onclose: () => resolve(answer) });
      s.body.append(profileForm(), h('p.note', tr('Name, Avatar, Land und deine Ergebnisse werden auf dem Spielserver gespeichert und in der Bestenliste gezeigt. Eine E-Mail brauchst du nicht. Löschen kannst du alles jederzeit in den Einstellungen.', 'Your name, avatar, country and results are stored on the game server and shown in the high scores. No email needed. You can delete everything at any time in the settings.')));
      s.footer(btn(tr('Verbinden', 'Connect'), () => { if (settings.name.trim().length < 2) { toast(tr('Bitte gib einen Namen mit mindestens zwei Zeichen ein.', 'Please enter a name with at least two characters.'), true); return; } answer = true; s.close(); }, 'gold big'));
    });
    if (!ok) return false; setSetting('online', true);
  }
  try { await app.online.connect(); return true; } catch (e) { toast(errorText(e), true); if (e.code === 'name-invalid') setSetting('online', false); return false; }
}

export const gameName = (id, app) => tx(packs.game(id)?.manifest.name || app.backend.games?.find((g) => g.id === id)?.name || id);

/** Alles, was über den Server geht: offene Tische, Turniere, Tischrunden. Ansehen lassen sich die letzten beiden auch ohne Namen. */
export async function openOnline(app, gameId, tab = 'tische') {
  if (!await app.online.available()) { noServer(app); return; }
  if (app.backend.lobby) { app.enterLobby(false); return; }
  const s = sheet(tr('Online spielen', 'Play online'), { wide: true, onclose: () => pane?.stop() }); const box = h('div'); let pane = null; let run = 0;
  const show = async (which) => {
    const mine = ++run; pane?.stop(); pane = null; s.foot.hidden = true; app.onlineTab = which;
    if (which === 'turniere') pane = tournamentPane(app, { game: gameId });
    else if (which === 'runden') { pane = circlePane(app, { game: gameId }); s.footer(btn(tr('Runde gründen', 'Start a circle'), pane.create, 'gold')); }
    else {
      if (settings.online && settings.name && app.online.state !== 'online') { fill(box, h('p.note', tr('Verbinde …', 'Connecting …'))); try { await app.online.connect(); } catch (e) { if (mine === run) fill(box, h('div.empty', h('p', errorText(e)), btn(tr('Noch einmal versuchen', 'Try again'), () => show('tische'), 'small'))); if (e.code === 'name-invalid') setSetting('online', false); return; } if (mine !== run) return; if (app.online.lobby) { s.close(); app.enterLobby(false); return; } }
      if (app.online.state !== 'online') { fill(box, h('div.empty', h('p', tr('Such dir einen Tisch mit anderen Leuten oder eröffne einen eigenen. Dafür brauchst du nur einen Namen.', 'Find a table with other people or open your own. All you need is a name.')), btn(tr('Verbinden', 'Connect'), async () => { if (await ensureOnline(app) && s.el.isConnected) show('tische'); }, 'gold'))); return; }
      pane = tablePane(app, gameId, s);
    }
    fill(box, pane.el);
  };
  s.body.append(h('div.row.between', { style: { flexWrap: 'wrap' } }, chips([{ value: 'tische', label: tr('Tische', 'Tables') }, { value: 'turniere', label: tr('Turniere', 'Tournaments') }, { value: 'runden', label: tr('Runden', 'Circles') }], tab, show, tr('Bereich', 'Section')), chatButton(app)), box); show(tab);
}

/** Setzt dich an einen Tisch aus der Liste oder aus dem Chat und fragt nach dem Passwort, wenn er eins hat. karte: Einladung aus dem Chat */
export async function joinTable(app, l, done) {
  const go = async (data) => { await app.online.joinLobby({ id: l.id, ...data }); done?.(); app.enterLobby(); }; const oops = (e) => toast(errorText(e), true);
  if (!l.locked) { await go(l.karte ? { karte: l.karte } : {}).catch(oops); return; }
  const w = sheet(tr('Passwort', 'Password')); const input = h('input.input', { type: 'text', autocomplete: 'off', maxlength: '40', 'aria-label': tr('Passwort', 'Password') }); const send = () => go({ password: input.value }).catch((e) => { oops(e); input.select(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); }); w.body.append(h('p', tr(`„${l.name}“ ist mit einem Passwort geschützt.`, `“${l.name}” is protected by a password.`)), input); w.footer(btn(tr('Beitreten', 'Join'), send, 'gold')); input.focus();
}

function tablePane(app, gameId, s) {
  const b = app.backend; const playable = together(b.games?.length ? b.games : packs.all('game').map((p) => p.manifest)); let filter = app.tableFilter && (!gameId || app.tableFilter.game === gameId) ? app.tableFilter : emptyFilter(gameId || ''); let list = [];
  const quick = async () => {
    // Der vollste offene Tisch gewinnt, egal welches Spiel. Gibt es keinen, wird nach dem Spiel gefragt.
    if (filter.game && !filterCount(filter)) { enter(b.quick(filter.game)); return; }
    const best = shown().filter((l) => !l.locked && l.state === 'open' && l.humans + l.bots < l.players).sort((x, y) => (y.humans / y.players) - (x.humans / x.players))[0];
    if (best) { enter(b.joinLobby({ id: best.id })); return; }
    if (filterCount(filter)) { openCreate(app, filter.game, enter, preset()); return; }   // passt keiner, eröffnet man ihn selbst
    const q = sheet(tr('Welches Spiel?', 'Which game?')); q.body.append(h('div.stack-v', playable.map((g) => btn(tx(g.name), () => { q.close(); enter(b.quick(g.id)); }, 'wide'))));
  };
  const el = h('div.stack-v', { style: { gap: '18px' } }); const box = h('div.stack-v');
  const manifestOf = (id) => packs.game(id)?.manifest || playable.find((g) => g.id === id);
  const shown = (f = filter) => list.filter((l) => fits(l, f, manifestOf(l.game)));
  /** Ein neuer Tisch übernimmt, wonach gerade gesucht wird. */
  const preset = () => ({ players: filter.seats || null, help: filter.help || 'frei', options: { ...filter.rules } });
  const enter = async (p) => { try { await p; s.close(); app.enterLobby(); } catch (e) { toast(errorText(e), true); } };
  const join = (l) => joinTable(app, l, () => s.close());
  const draw = () => {
    app.tableFilter = filter; const show = shown(); const n = filterCount(filter); filterBtn.textContent = n ? `${tr('Filter', 'Filter')} (${n})` : tr('Filter', 'Filter'); filterBtn.classList.toggle('on', n > 0);
    const row = (l) => {
      const m = manifestOf(l.game); const tags = ruleTags(m, l.options || {}, 14); const help = l.help && l.help !== 'frei' && h('span.tag.gold', tr(`Spielhilfe: ${helpName(l.help)}`, `Help: ${helpName(l.help)}`));
      return h('div.lobby-row', h('b', l.name, l.locked && h('span.tag.gold', { style: { marginInlineStart: '8px', verticalAlign: '3px' } }, tr('Passwort', 'Password'))),
        h('small', `${gameName(l.game, app)}, ${tr(`${l.humans} von ${l.players} Plätzen`, `${l.humans} of ${l.players} seats`)}, ${lengthText(l)}${l.host?.country ? `, ${countryName(l.host.country)}` : ''}${l.state === 'playing' ? `, ${tr('läuft', 'in progress')}` : ''}`),
        btn(tr('Beitreten', 'Join'), () => join(l), 'green small', { disabled: l.state !== 'open' || l.humans + l.bots >= l.players }), (tags || help) && h('div.rules-line', help, tags));
    };
    const open = () => openCreate(app, filter.game, enter, preset());
    fill(box, show.length ? show.map(row) : list.length && (n || filter.game) ? h('div.empty', h('p', tr('Kein Tisch passt zu deiner Suche.', 'No table matches your search.')), h('div.row', { style: { flexWrap: 'wrap', justifyContent: 'center' } }, btn(tr('Alle zeigen', 'Show all'), () => { filter = emptyFilter(); fill(gameBox, gameSelect(playable, '', pickGame)); draw(); }, 'muted'), btn(tr('So einen Tisch eröffnen', 'Open a table like this'), open, 'gold')))
      : h('div.empty', h('p', tr('Gerade ist kein Tisch offen. Mach den ersten auf, andere sehen ihn sofort.', 'No table is open right now. Open the first one, others will see it at once.')), btn(tr('Tisch eröffnen', 'Open a table'), open, 'gold')));
  };
  const pickGame = (v) => { filter = { ...filter, game: v, rules: {} }; draw(); }; const gameBox = h('div.grow', gameSelect(playable, filter.game, pickGame));
  const filterBtn = btn(tr('Filter', 'Filter'), () => openFilter(playable, filter, (f) => shown(f).length, (f) => { filter = f; fill(gameBox, gameSelect(playable, f.game, pickGame)); draw(); }), 'blue');
  const off = b.on('lobbies', (m) => { list = m.list; if (box.isConnected) draw(); });
  const code = h('input.input', { placeholder: tr('Einladungscode', 'Invite code'), maxlength: '6', autocapitalize: 'characters', autocomplete: 'off', 'aria-label': tr('Einladungscode', 'Invite code'), style: { textTransform: 'uppercase' } });
  el.append(h('div.row', { style: { gap: '10px' } }, gameBox, filterBtn), box, h('form.row', { style: { flexWrap: 'wrap' }, onsubmit: (e) => { e.preventDefault(); if (code.value.trim()) enter(b.joinLobby({ code: code.value.trim().toUpperCase() })); } }, h('div', { style: { flex: '1 1 190px' } }, code), h('button.btn', { type: 'submit' }, tr('Mit Code beitreten', 'Join with code'))));
  s.footer(btn(tr('Schnelles Spiel', 'Quick game'), quick, 'blue'), btn(tr('Tisch eröffnen', 'Open a table'), () => openCreate(app, filter.game, enter, preset()), 'gold')); draw(); b.watchLobbies();
  return { el, stop() { off(); b.unwatchLobbies(); } };
}

/** circle: gründet eine Tischrunde statt eines Tischs.
 * make: eröffnet den Tisch. Am selben Ort (nearby) gibt es weder Passwort noch Liste, wer in der Nähe ist, sieht ihn. */
export function openCreate(app, gameId, enter, wish = {}, { nearby = false, circle = false, make = (data) => (circle ? app.online.createCircle(data) : app.backend.createLobby(data)) } = {}) {
  const games = together(!nearby && app.backend.games?.length ? app.backend.games : packs.all('game').filter((p) => !nearby || !p.imported).map((p) => p.manifest)); const st = { game: gameId || (circle && games.find((g) => g.id === 'skat')?.id) || games[0].id, password: '', listed: true, help: wish.help || 'frei', results: 'public', entry: 'invite' };
  const s = sheet(circle ? tr('Tischrunde gründen', 'Start a card circle') : nearby ? tr('Tisch anbieten', 'Offer a table') : tr('Tisch eröffnen', 'Open a table')); const rest = h('div.stack-v');
  const name = h('input.input', { maxlength: '30', value: circle ? tr(`Runde von ${settings.name}`, `${settings.name}’s circle`) : tr(`Tisch von ${settings.name}`, `${settings.name}’s table`), 'aria-label': circle ? tr('Name der Runde', 'Name of the circle') : tr('Name des Tischs', 'Table name') });
  /* Ergebnisse privat heißt: nur mit Einladung */
  const entry = h('div'); const drawEntry = () => fill(entry, field(tr('Beitreten', 'Joining'), chips([{ value: 'invite', label: tr('nur mit Einladung', 'invitation only') }, ...(st.results === 'public' ? [{ value: 'open', label: tr('alle', 'anyone') }] : [])], st.entry, (v) => { st.entry = v; }))); drawEntry();
  const seen = h('p.note'); const say = () => { seen.textContent = st.results === 'public' ? tr('Namen, Punkte und Partien kann jeder ansehen.', 'Anyone can see names, points and games.') : tr('Namen, Punkte und Partien sehen nur die Mitglieder. Später lässt sich das nicht mehr öffentlich machen.', 'Only members see names, points and games. This cannot be made public later.'); }; say();
  const club = circle && [field(tr('Ergebnisse', 'Results'), chips([{ value: 'public', label: tr('öffentlich', 'public') }, { value: 'private', label: tr('nur für Teilnehmer', 'members only') }], st.results, (v) => { st.results = v; if (v === 'private') st.entry = 'invite'; drawEntry(); say(); })), seen, entry];
  const pass = h('input.input', { maxlength: '40', placeholder: tr('Leer lassen für einen offenen Tisch', 'Leave empty for an open table'), autocomplete: 'off', 'aria-label': tr('Passwort', 'Password'), oninput: () => { note(); } });
  const info = h('p.note'); const note = () => { info.textContent = pass.value || !st.listed ? tr('Private Runde: freier Text im Chat ist erlaubt.', 'Private table: free text in the chat is allowed.') : tr('Offene Runde: Im Chat gibt es nur fertige Sätze.', 'Open table: ready-made phrases only in the chat.'); };
  const draw = () => {
    const m = games.find((g) => g.id === st.game); const wanted = st.game === gameId ? wish : {}; st.rounds = null; st.options = cleanOptions(m, wanted.options); const counts = () => playerCounts(m, st.options).filter((n) => n > 1); st.players = counts().includes(wanted.players) ? wanted.players : usualPlayers(m, st.options); const rounds = roundsField(m, st); const seats = h('div');
    const places = () => { if (!counts().includes(st.players)) st.players = usualPlayers(m, st.options); fill(seats, counts().length > 1 && field(tr('Plätze', 'Seats'), chips(counts().map((n) => ({ value: n, label: String(n) })), st.players, (n) => { st.players = n; rounds.redraw(); }))); }; places();
    const drawer = m.options?.length > 0 && rulesDrawer(m, st.options, () => { places(); rounds.redraw(); });
    fill(rest, m.options?.some((o) => o.main) && drawer.firstChild, seats, rounds, helpField(st.help, (v) => { st.help = v; }, m, true), drawer);
  };
  s.body.append(field(tr('Spiel', 'Game'), h('select.select', { 'aria-label': tr('Spiel', 'Game'), onchange: (e) => { st.game = e.target.value; draw(); } }, games.map((g) => h('option', { value: g.id, selected: g.id === st.game }, tx(g.name))))), field(circle ? tr('Name der Runde', 'Name of the circle') : tr('Name des Tischs', 'Table name'), name), ...(circle ? club : nearby ? [] : [field(tr('Passwort', 'Password'), pass), toggle(tr('In der Liste zeigen', 'Show in the list'), true, (v) => { st.listed = v; note(); }, tr('Ausgeschaltet kommt man nur mit dem Einladungscode herein.', 'When off, people can only join with the invite code.')), info]), rest); draw(); note();
  s.footer(btn(circle ? tr('Gründen', 'Start') : nearby ? tr('Anbieten', 'Offer') : tr('Eröffnen', 'Open'), () => { s.close(); enter(make({ name: name.value.trim() || undefined, game: st.game, players: st.players, options: st.options, rounds: st.rounds, help: st.help, ...(circle ? { results: st.results, entry: st.entry } : { password: pass.value || undefined, listed: st.listed }) })); }, 'gold big'));
}

/** Warteraum einer Lobby. */
export function lobbyRoom(app) {
  theme('kammer'); const b = app.backend; const root = h('main.home', { style: { maxWidth: '760px' } }); const { muted } = app;
  const manifest = () => packs.game(b.lobby.game)?.manifest || b.games.find((g) => g.id === b.lobby.game);
  const chatApi = { backend: b, get lobby() { return b.lobby; }, pack: { manifest: manifest() }, chat: (d) => b.chat(d) };
  const guard = async (p) => { try { await p; } catch (e) { toast(errorText(e), true); } };
  const chatBox = h('div.lobby-chat');
  let chat = null; let free = null;
  const drawChat = () => { if (chat && free === b.lobby?.freeText) { chat.refresh(); return; } free = b.lobby?.freeText; chat = chatParts(chatApi, app.chatLog, muted); fill(chatBox, chat.list, chat.quick, chat.form); };
  const editRules = (l, m) => {
    const st = { rounds: l.rounds, players: l.seats.length, options: { ...l.options }, help: l.help || 'frei' }; const s = sheet(tr('Regeln am Tisch', 'Table rules'));
    const rounds = roundsField(m, st);
    s.body.append(rounds, helpField(st.help, (v) => { st.help = v; }, m, true), ...optionControls(m, st.options, () => rounds.redraw())); s.footer(btn(tr('Übernehmen', 'Apply'), async () => { try { await b.configLobby({ rounds: st.rounds, options: st.options, help: st.help }); s.close(); } catch (e) { toast(errorText(e), true); } }, 'gold'));
  };
  const invite = (l, link) => h('div.panel', { style: { padding: '14px 16px' } }, h('div.row.between', { style: { flexWrap: 'wrap' } }, h('div', h('div.note', tr('Einladungscode', 'Invite code')), h('div.code', l.code)), btn(tr('Link teilen', 'Share link'), async () => { const text = tr(`Komm an meinen Kartentisch: ${l.name}`, `Join my card table: ${l.name}`); try { if (navigator.share) await navigator.share({ title: 'Kartenkammer', text, url: link }); else { await navigator.clipboard.writeText(link); toast(tr('Link kopiert.', 'Link copied.')); } } catch { /* abgebrochen */ } }, 'blue')));
  const draw = () => {
    const l = b.lobby; if (!l) return; const cup = l.tournament; const host = !cup && l.hostId === b.you.id; const m = manifest(); const link = `${shareBase(b)}#code=${l.code}`; const humans = l.seats.filter((x) => x.kind === 'human').length;
    fill(root, h('header.masthead', { style: { gridTemplateColumns: '1fr' } }, h('h1', { style: { fontSize: 'clamp(34px, 9vw, 56px)' } }, cup ? tx(cup.name) : l.name), cup && h('p.lead', tr(`${cup.leg}. Durchgang von ${cup.legs}, Tisch ${cup.table}`, `Leg ${cup.leg} of ${cup.legs}, table ${cup.table}`)), l.circle && h('p.lead', tr(`Tischrunde: ${l.circle.name}`, `Card circle: ${l.circle.name}`)), h('p', `${tx(m.name)}, ${lengthText(l)}`), h('p.note', l.help && l.help !== 'frei' ? tr(`Spielhilfe: ${helpName(l.help)}, für alle gleich`, `Game help: ${helpName(l.help)}, the same for everyone`) : tr('Spielhilfe: wählt jeder selbst', 'Game help: everyone chooses')), m.options?.length > 0 && ruleList(m, l.options)),
      h('div.stack-v', { style: { gap: '18px' } }, b.nearby ? nearbySign(b) : l.code && !l.circle && invite(l, link),
        h('div.stack-v', l.seats.map((x, i) => {
          if (x.kind === 'human') return h('div.seat', h('img.portrait', { src: packs.avatarUrl(x.avatar), alt: '' }), h('div.grow', x.name, !b.nearby && x.country && h('span.tag', { style: { marginInlineStart: '8px' } }, x.country), h('div.note', [x.id === l.hostId && tr('Gastgeber', 'Host'), x.online === false && tr('nicht verbunden', 'not connected')].filter(Boolean).join(', ') || (x.id === b.you.id ? tr('Du', 'You') : tr('Mitspieler', 'Player')))), host && x.id !== b.you.id && btn(tr('Entfernen', 'Remove'), async () => { if (await confirmSheet(tr(`${x.name} entfernen?`, `Remove ${x.name}?`), b.nearby ? tr('Wer entfernt wird, kommt an diesen Tisch nicht zurück.', 'Whoever is removed cannot come back to this table.') : tr('Der Einladungscode wird dabei erneuert.', 'The invite code will be renewed.'), tr('Entfernen', 'Remove'))) guard(b.kick(x.id)); }, 'muted small'));
          if (x.kind === 'ai') { const c = packs.character(x.character); return h('div.seat', h('img.portrait', { src: c?.url, alt: '' }), h('div.grow', x.name || tx(c?.name), h('div', levelMark(x.level))), host && btn(tr('Frei machen', 'Free up'), () => guard(b.setSeat({ seat: i, to: 'open' })), 'muted small')); }
          return h('div.seat', h('div.free'), h('div.grow.note', tr('Freier Platz', 'Open seat')), host && btn(tr('KI setzen', 'Add AI'), async () => { const c = await pickOpponent(l.game); if (c) guard(b.setSeat({ seat: i, to: 'ai', character: c.key, level: c.level })); }, 'small'));
        })),
        host ? h('div.stack-v', btn(humans > 1 || l.seats.every((x) => x.kind !== 'open') ? tr('Partie starten', 'Start the game') : tr('Mit KI auffüllen und starten', 'Fill with AI and start'), () => guard(b.startLobby()), 'gold big wide'), !l.circle && btn(tr('Regeln ändern', 'Change the rules'), () => editRules(l, m), 'wide')) : h('p.empty', cup ? tr('Es geht los, sobald alle da sind.', 'It starts as soon as everyone is here.') : tr('Der Gastgeber startet die Partie.', 'The host starts the game.')),
        l.startsAt && h('p.count.empty', ''),
        !b.nearby && !cup && !l.circle && app.saal.ready && l.seats.some((x) => x.kind === 'open') && btn(l.listed ? tr('Im Chat Mitspieler suchen', 'Find players in the chat') : tr('Jemanden aus dem Chat einladen', 'Invite someone from the chat'), () => openSaal(app, l.listed ? { teile: [['suche-leute', l.game]], tisch: true } : {}), 'blue wide'),
        h('h3.section-t', tr('Chat', 'Chat')), chatBox, btn(b.host ? tr('Tisch schließen', 'Close the table') : tr('Tisch verlassen', 'Leave the table'), async () => { if (humans > 1 && !await confirmSheet(b.host ? tr('Tisch schließen?', 'Close the table?') : tr('Tisch verlassen?', 'Leave the table?'), b.host ? hostLeaves() : b.nearby ? tr('Du kannst zurückkommen, solange ein Platz frei ist.', 'You can come back while a seat is free.') : cup ? tr('Du kannst über das Turnier zurückkommen, bis die Partie beginnt. Danach spielt eine KI für dich und du wirst Letzter am Tisch.', 'You can come back through the tournament until the game starts. After that an AI plays for you and you finish last at this table.') : l.circle ? tr('Du kannst über deine Tischrunde zurückkommen, solange ein Platz frei ist.', 'You can come back through your card circle while a seat is free.') : tr('Du kannst mit dem Code zurückkommen, solange ein Platz frei ist.', 'You can come back with the code while a seat is free.'), b.host ? tr('Schließen', 'Close') : tr('Verlassen', 'Leave'))) return; stop(); b.leaveLobby(); await app.home(l.game); if (cup) openTournament(app, cup.id); else if (l.circle) openCircle(app, l.circle.id); }, 'muted')));
  };
  const offs = [b.on('lobby', () => { if (!root.isConnected && started) return; if (b.lobby.state === 'playing') { stop(); app.startRemote(); return; } draw(); }), b.on('lobbyLeft', (m) => { stop(); app.home(); toast(m.reason === 'kicked' ? tr('Der Gastgeber hat dich vom Tisch genommen.', 'The host removed you from the table.') : m.reason === 'gone' && !b.nearby ? tr('Der Server wurde neu gestartet, den Tisch gibt es nicht mehr.', 'The server was restarted, this table no longer exists.') : tr('Der Tisch wurde geschlossen.', 'The table was closed.')); }), b.on('error', (e) => toast(errorText(e), true)), b.on('offered', () => draw()), b.on('status', (s) => { if (s === 'lost') toast(tr('Verbindung verloren. Ich verbinde neu …', 'Connection lost. Reconnecting …'), true); }), b.on('chat', (m) => { app.chatLog.push(m); if (!muted.has(m.from.id)) { drawChat(); play('say'); } })];
  const count = () => { const el = root.querySelector('.count'); const at = b.lobby?.startsAt; if (el && at) { const n = Math.max(0, Math.ceil((at - Date.now()) / 1000)); const full = b.lobby.seats.every((x) => x.kind !== 'open' && x.online !== false); el.textContent = b.lobby.tournament && !full ? tr(`Wir warten bis ${clock(at)} Uhr auf alle, noch ${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}. Für wen fehlt, spielt eine KI.`, `We wait for everyone until ${clock(at)}, ${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')} left. An AI plays for whoever is missing.`) : tr(`Alle Plätze sind besetzt. Es geht los in ${n} …`, `All seats are taken. Starting in ${n} …`); } };
  const ticker = setInterval(() => { if (!root.isConnected && started) clearInterval(ticker); else count(); }, 250);
  let started = false; const stop = () => { clearInterval(ticker); offs.forEach((f) => f()); }; draw(); drawChat(); setTimeout(() => { started = true; }, 0); return root;
}

/** Einladungslink #code=ABC123 */
export async function joinByCode(app, code) {
  history.replaceState(history.state, '', location.pathname + location.search);
  if (settings.online && settings.name && !await confirmSheet(tr('Einladung annehmen?', 'Accept the invitation?'), tr(`Du setzt dich als ${settings.name} an den Tisch mit dem Code ${code}.`, `You will join the table with code ${code} as ${settings.name}.`), tr('Beitreten', 'Join'), 'gold')) return;
  if (!await ensureOnline(app)) return; try { await app.backend.joinLobby({ code }); app.enterLobby(); } catch (e) { toast(errorText(e), true); } }
