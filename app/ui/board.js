/* Bestenlisten: weltweit, nach Land und auf diesem Gerät. */
import { h, fill } from '../dom.js';
import { tr, tx, num, countryName, countries } from '../i18n.js';
import { settings, stats } from '../store.js';
import * as packs from '../packs.js';
import { btn, sheet, chips, field, errorText } from './common.js';

export function openBoard(app, gameId) {
  const playable = packs.all('game'); const q = { game: gameId || playable[0].id, scope: app.backend.state === 'none' ? 'device' : 'world', mode: 'online', period: 'all', country: settings.country || 'DE' };
  const alone = () => { const p = packs.game(q.game)?.manifest.players; return p && Math.max(...(Array.isArray(p) ? p : [p.max])) === 1; };   // Patiencen: es zählt die beste Punktzahl
  const s = sheet(tr('Bestenliste', 'High scores'), { wide: true }); const box = h('div'); const filters = h('div.stack-v'); let run = 0;
  const draw = () => {
    fill(filters, playable.length > 1 && field(tr('Spiel', 'Game'), chips(playable.map((p) => ({ value: p.id, label: tx(p.manifest.name) })), q.game, (v) => { q.game = v; draw(); load(); })),
      app.backend.state !== 'none' && chips([{ value: 'world', label: tr('Weltweit', 'Worldwide') }, { value: 'country', label: countryName(q.country) }, { value: 'device', label: tr('Dieses Gerät', 'This device') }], q.scope, (v) => { q.scope = v; draw(); load(); }, tr('Bereich', 'Scope')),
      q.scope === 'country' && h('select.select', { 'aria-label': tr('Land', 'Country'), onchange: (e) => { q.country = e.target.value; draw(); load(); } }, countries().map((c) => h('option', { value: c.code, selected: c.code === q.country }, c.name))),
      q.scope !== 'device' && h('div.row', { style: { flexWrap: 'wrap', gap: '8px 20px' } }, !alone() && chips([{ value: 'online', label: tr('Gegen Menschen', 'Against people') }, { value: 'solo', label: tr('Gegen KI', 'Against AI') }], q.mode, (v) => { q.mode = v; load(); }), chips([{ value: 'all', label: tr('Gesamt', 'All time') }, { value: 'month', label: tr('Dieser Monat', 'This month') }], q.period, (v) => { q.period = v; load(); })));
  };
  const device = () => {
    const st = stats.get(q.game); if (!st.games) return h('div.empty', h('p', tr('Hier stehen deine besten Partien, sobald du eine zu Ende gespielt hast.', 'Your best games appear here once you have finished one.')));
    return h('div.stack-v', h('p', tr(`${st.games === 1 ? 'Eine Partie' : `${num(st.games)} Partien`} gespielt, ${num(st.wins)} gewonnen. Längste Siegesserie: ${num(st.bestStreak)}.`, `${st.games === 1 ? 'One game' : `${num(st.games)} games`} played, ${num(st.wins)} won. Longest winning streak: ${num(st.bestStreak)}.`)), h('table.board-t', h('thead', h('tr', h('th.l', tr('Platz', 'Rank')), h('th', tr('Punkte', 'Points')), h('th', tr('Runden', 'Rounds')), h('th', tr('Datum', 'Date')))), h('tbody', st.list.slice(0, 10).map((r, i) => h('tr', h('td.l', String(i + 1)), h('td.big', num(packs.game(q.game)?.manifest.penalty ? 0 - r.points : r.points)), h('td', String(r.rounds)), h('td', new Date(r.at).toLocaleDateString(settings.lang)))))));
  };
  const row = (r) => h(`tr${r.you ? '.you' : ''}`, h('td.l', String(r.place)), h('td.l', h('div.row', h('img.portrait', { src: packs.avatarUrl(r.avatar), alt: '' }), h('span', r.name, r.same && h('span.note', ` #${r.tag}`)), r.country && h('span.tag', { title: countryName(r.country) }, r.country))), h('td.big', num(alone() ? r.best ?? 0 : r.rating)), h('td', num(r.games)), h('td', num(r.wins)));
  const load = async () => {
    const mine = ++run; foot.hidden = q.scope === 'device'; foot.textContent = alone() ? tr('Es zählt deine beste Partie auf dem Server.', 'Your best game on the server counts.') : tr('Es zählen nur Partien, die auf dem Server gespielt wurden. Alle starten mit 1000 Wertungspunkten.', 'Only games played on the server count. Everyone starts at a rating of 1000.'); if (q.scope === 'device') { fill(box, device()); return; }
    fill(box, h('p.note', tr('Lade …', 'Loading …')));
    try {
      const { ensureOnline } = await import('./online.js');
      if (app.backend.state !== 'online' && !settings.online) { const probe = app.backend.state === 'none'; if (mine !== run) return; fill(box, h('div.empty', h('p', probe ? errorText({ code: 'no-server' }) : tr('Für die weltweite Liste verbindet sich die App mit dem Spielserver.', 'For the worldwide list, the app connects to the game server.')), btn(tr('Verbinden', 'Connect'), async () => { if (await ensureOnline(app)) load(); else if (app.backend.state === 'none') load(); }, 'gold'))); return; }
      await app.backend.connect(); const r = await app.backend.board({ game: q.game, mode: alone() ? 'solo' : q.mode, scope: q.scope, country: q.scope === 'country' ? q.country : undefined, period: q.period }); if (mine !== run) return;
      const names = new Map(); for (const x of r.rows) { const k = x.name.toLowerCase(); names.set(k, (names.get(k) || 0) + 1); } for (const x of r.rows) x.same = names.get(x.name.toLowerCase()) > 1;
      if (!r.rows.length) { fill(box, h('div.empty', h('p', tr('Noch niemand auf dieser Liste. Der erste Platz ist frei.', 'Nobody on this list yet. First place is open.')))); return; }
      fill(box, h('div', { style: { overflowX: 'auto' } }, h('table.board-t', h('thead', h('tr', h('th.l', tr('Platz', 'Rank')), h('th.l', tr('Name', 'Name')), h('th', alone() ? tr('Punkte', 'Points') : tr('Wertung', 'Rating')), h('th', tr('Partien', 'Games')), h('th', tr('Siege', 'Wins')))), h('tbody', r.rows.map(row), r.you && !r.rows.some((x) => x.you) && row({ ...r.you, you: true })))));
    } catch (e) { if (mine === run) fill(box, h('div.empty', h('p', errorText(e)), btn(tr('Noch einmal versuchen', 'Try again'), load, 'small'))); }
  };
  const foot = h('p.note', tr('Es zählen nur Partien, die auf dem Server gespielt wurden. Alle starten mit 1000 Wertungspunkten.', 'Only games played on the server count. Everyone starts at a rating of 1000.')); s.body.append(filters, box, foot); draw(); load();
}
