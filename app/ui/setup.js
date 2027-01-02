/* Neue Partie gegen KI vorbereiten. */
import { h, fill } from '../dom.js';
import { tr, tx, openArea } from '../i18n.js';
import { read, write, saves, settings, setSetting } from '../store.js';
import { defaultOptions, cleanOptions, withoutOnce, playerCounts, usualPlayers, roundChoices, goalOf, teamsOf } from '../../core/runtime.js';
import * as packs from '../packs.js';
import { LEVELS, btn, sheet, chips, field, optionControls, rulesDrawer, helpField, levelMark, toggle, toast, errorText } from './common.js';

/** Figur auswählen. */
export function pickOpponent(gameId, current) {
  return new Promise((resolve) => {
    let done = null; const s = sheet(tr('Gegner wählen', 'Choose an opponent'), { wide: true, onclose: () => resolve(done) });
    s.body.append(h('div.opponents', packs.characters(gameId).sort((a, b) => a.level - b.level).map((c) => h(`button.opp${c.key === current ? '.on' : ''}`, { type: 'button', onclick: () => { done = c; s.close(); } }, h('img.pix', { src: c.url, alt: '' }), h('b', tx(c.name)), levelMark(c.level), h('small', tx(c.about))))));
  });
}
/** Übliche Spielerzahl: vier, wenn drei nicht geht, sonst drei, wenn es Auswahl gibt. */
export function defaultCrew(gameId, n) {
  const all = packs.characters(gameId); const easy = all.filter((c) => c.level === 1); const mid = all.filter((c) => c.level === 2);
  return [...new Set([easy[0], mid[0], easy[1], mid[1], ...all].filter(Boolean).map((c) => c.key))].slice(0, n);
}

/** Lauter Gegner einer Stärke. Reichen die Figuren nicht, kommen die nächststärkeren dazu, dann die schwächeren. */
export function crewOf(gameId, n, level) { const far = (c) => (c.level >= level ? c.level - level : 10 + level - c.level); return packs.characters(gameId).sort((a, b) => far(a) - far(b)).map((c) => c.key).slice(0, n); }

/** Startet ohne Umwege: angefangene Partie fortsetzen oder Bauernskat gegen leichte Gegner. */
export function quickStart(app) {
  const last = read('last', null); const id = packs.game(last) ? last : 'offiziersskat';
  if (saves.get(id)) { app.resume(id); return; }
  const m = packs.game(id).manifest; const old = read(`setup.${id}`, null); const counts = playerCounts(m, old?.options); const players = counts.includes(old?.players) ? old.players : usualPlayers(m);
  const known = packs.characters(id).map((c) => c.key); const crew = (old?.crew || []).filter((k) => known.includes(k)); while (crew.length < players - 1) crew.push(defaultCrew(id, 8).find((k) => !crew.includes(k)) || known[0]);
  const seats = [{ kind: 'human' }, ...crew.slice(0, players - 1).map((key) => { const c = packs.character(key); return { kind: 'ai', key, name: tx(c.name), level: c.level, pack: c.pack }; })];
  app.playLocal({ gameId: id, seats, options: old ? cleanOptions(m, old.options) : defaultOptions(m), rounds: goodRounds(m, players, old?.rounds) });
}

/** Gemerkte Rundenzahl, wenn sie noch passt, sonst die übliche. */
export function goodRounds(m, players, wish) { const r = roundChoices(m, players); return r.choices.includes(wish) ? wish : r.default; }
/** Feld für die Rundenzahl. redraw(), wenn sich die Zahl der Sitze ändert. */
export function roundsField(m, state) {
  const box = h('div'); box.redraw = () => {
    const { choices } = roundChoices(m, state.players); state.rounds = goodRounds(m, state.players, state.rounds);
    fill(box, choices.length > 1 && !goalOf(m, state.options) && field(tr('Runden', 'Rounds'), chips(choices.map((n) => ({ value: n, label: String(n) })), state.rounds, (n) => { state.rounds = n; })));
  }; box.redraw(); return box;
}

export function openSetup(app, book, go) {
  openArea(book.id);
  const m = book.pack.manifest; const counts = playerCounts(m); const last = read(`setup.${book.id}`, null);
  const state = { players: playerCounts(m, last?.options).includes(last?.players) ? last.players : usualPlayers(m, last?.options), rounds: last?.rounds, options: last ? cleanOptions(m, last.options) : defaultOptions(m), crew: last?.crew || [], ranked: false };
  const s = sheet(tr('Neue Partie', 'New game')); const opp = h('div.opponents');
  const crew = () => { const known = packs.characters(book.id).map((c) => c.key); state.crew = state.crew.filter((k) => known.includes(k)); const fallback = defaultCrew(book.id, 8).filter((k) => !state.crew.includes(k)); while (state.crew.length < state.players - 1) state.crew.push(fallback.shift() || known[0]); return state.crew.slice(0, state.players - 1); };
  const people = h('div'); const strength = h('div.gap-s');
  const online = h('div');
  const draw = () => { online.hidden = state.players === 1 && Math.max(...counts) > 1; fill(people, state.players > 1 && field(state.players > 2 ? tr('Deine Mitspieler', 'Your opponents') : tr('Dein Gegner', 'Your opponent'), h('div.stack-v', strength, opp))); drawCrew(); };
  const partner = (seat) => { const t = teamsOf(m, state.players, state.options); return !!t && t[seat] === t[0]; };
  /* Eine Stärke für alle: tauscht die Runde aus. Wer mischen will, tippt die Figuren einzeln an. */
  const levels = [...new Set(packs.characters(book.id).map((c) => c.level))].sort((a, b) => a - b); const same = () => { const l = crew().map((key) => packs.character(key).level); return l.every((x) => x === l[0]) ? l[0] : null; };
  const drawStrength = () => fill(strength, levels.length > 1 && chips(levels.map((l) => ({ value: l, label: LEVELS()[l] })), same(), (l) => { state.crew = crewOf(book.id, state.players - 1, l); drawCrew(); }));
  const drawCrew = () => { drawStrength(); fill(opp, crew().map((key, i) => { const c = packs.character(key); return h('button.opp', { type: 'button', 'aria-label': tr(`Gegner ${i + 1}: ${tx(c.name)}, ändern`, `Opponent ${i + 1}: ${tx(c.name)}, change`), onclick: async () => { const pick = await pickOpponent(book.id, key); if (pick) { const j = state.crew.indexOf(pick.key); if (j >= 0) state.crew[j] = key; state.crew[i] = pick.key; draw(); } } }, h('img.pix', { src: c.url, alt: '' }), h('b', tx(c.name), partner(i + 1) && h('span.tag.gold', { style: { marginInlineStart: '8px' } }, tr('dein Partner', 'your partner'))), levelMark(c.level), h('small', tr('Antippen zum Wechseln', 'Tap to change'))); })); };
  draw();
  const rounds = roundsField(m, state); const seatsBox = h('div');
  const places = () => { const now = playerCounts(m, state.options); fill(seatsBox, now.length > 1 && field(tr('Spieler am Tisch', 'Players at the table'), chips(now.map((n) => ({ value: n, label: String(n) })), state.players, (n) => { state.players = n; draw(); rounds.redraw(); }))); };   // die Spielart kann die Zahl der Plätze festlegen
  const main = m.options?.some((o) => o.main); const drawer = m.options?.length && Math.max(...counts) > 1 && rulesDrawer(m, state.options, () => { if (!playerCounts(m, state.options).includes(state.players)) { state.players = usualPlayers(m, state.options); draw(); } else if ([m.teams].flat().some((x) => x?.needs)) draw(); places(); rounds.redraw(); }); if (main && drawer) s.body.append(drawer.firstChild);
  s.body.append(seatsBox); places();
  s.body.append(people);
  s.body.append(rounds);
  if (m.options?.length && Math.max(...counts) === 1) s.body.append(...optionControls(m, state.options, () => rounds.redraw(), undefined, true)); else if (drawer) s.body.append(drawer);
  s.body.append(helpField(settings.help, (v) => setSetting('help', v), m));
  if (!book.pack.imported && app.backend.state !== 'none') online.append(toggle(tr('Für die weltweite Bestenliste spielen', 'Play for the worldwide high scores'), false, (v) => { state.ranked = v; }, tr('Die Partie läuft dann auf dem Server. Den Tipp-Knopf gibt es dabei nicht.', 'The game then runs on the server. The hint button is off in this mode.')));
  s.body.append(online);
  const old = saves.get(book.id); if (old) s.body.append(h('p.note', old.snapshot?.round > 1 ? tr(`Deine angefangene Partie (Runde ${old.snapshot.round}) wird damit beendet.`, `This ends the game you have in progress (round ${old.snapshot.round}).`) : tr('Deine angefangene Partie wird damit beendet.', 'This ends the game you have in progress.')));
  s.footer(btn(tr('Karten geben', 'Deal the cards'), async () => {
    write(`setup.${book.id}`, { players: state.players, rounds: state.rounds, options: withoutOnce(m, state.options), crew: state.crew.slice(0, 7) });
    const seats = [{ kind: 'human' }, ...crew().map((key) => { const c = packs.character(key); return { kind: 'ai', key, name: tx(c.name), level: c.level, pack: c.pack }; })];
    if (state.ranked && !online.hidden) {
      const { ensureOnline } = await import('./online.js'); if (!await ensureOnline(app)) return;
      try { await app.backend.solo({ game: book.id, players: state.players, options: state.options, rounds: state.rounds, bots: seats.slice(1).map((x) => ({ character: x.key, level: x.level })) }); s.close(); go(() => app.enterLobby())(); } catch (e) { toast(errorText(e), true); }
      return;
    }
    s.close(); go(() => app.playLocal({ gameId: book.id, seats, options: state.options, rounds: state.rounds }))();
  }, 'gold big'));
}
