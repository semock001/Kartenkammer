/*
 * Erfolge und Freischaltungen. Jeder Erfolg gibt ein Siegel, und je mehr Siegel, desto mehr eigene Dinge für die Kammer.
 * Alles bleibt auf dem Gerät. Drei Quellen: allgemeine Erfolge (GENERAL), drei Stufen für Siege in jedem Spiel (TIERS)
 * und besondere Leistungen, die ein Spiel selbst meldet (manifest.feats, result.feats).
 */
import { read, write, stats, purse } from './store.js';
import * as packs from './packs.js';
import { tally } from './tag.js';

/* --- Belohnungen: in dieser Reihenfolge, ab so vielen Siegeln --- */
export const REWARDS = [
  { at: 2, kind: 'prop', id: 'teekanne', w: 47, h: 36, name: { de: 'Teekanne', en: 'Teapot' } },
  { at: 4, kind: 'back', id: 'sterne', name: { de: 'Kartenrücken „Sternenkarte“', en: 'Card back “Star chart”' } },
  { at: 6, kind: 'cloth', id: 'bordeaux', name: { de: 'Tischtuch „Bordeaux“', en: 'Tablecloth “Bordeaux”' } },
  { at: 8, kind: 'avatar', id: 'otter', name: { de: 'Avatar Otter', en: 'Otter avatar' } },
  { at: 11, kind: 'prop', id: 'buddelschiff', w: 48, h: 30, name: { de: 'Buddelschiff', en: 'Ship in a bottle' } },
  { at: 14, kind: 'back', id: 'rauten', name: { de: 'Kartenrücken „Rauten“', en: 'Card back “Diamonds”' } },
  { at: 17, kind: 'cloth', id: 'mitternacht', name: { de: 'Tischtuch „Mitternacht“', en: 'Tablecloth “Midnight”' } },
  { at: 20, kind: 'avatar', id: 'dachs', name: { de: 'Avatar Dachs', en: 'Badger avatar' } },
  { at: 24, kind: 'prop', id: 'spieluhr', w: 42, h: 35, name: { de: 'Spieluhr', en: 'Music box' } },
  { at: 28, kind: 'back', id: 'wellen', name: { de: 'Kartenrücken „Wellen“', en: 'Card back “Waves”' } },
  { at: 32, kind: 'cloth', id: 'honig', name: { de: 'Tischtuch „Honig“', en: 'Tablecloth “Honey”' } },
  { at: 36, kind: 'avatar', id: 'wolf', name: { de: 'Avatar Wolf', en: 'Wolf avatar' } },
  { at: 41, kind: 'prop', id: 'grammophon', w: 47, h: 44, name: { de: 'Grammophon', en: 'Gramophone' } },
  { at: 46, kind: 'back', id: 'labyrinth', name: { de: 'Kartenrücken „Labyrinth“', en: 'Card back “Maze”' } },
  { at: 52, kind: 'cloth', id: 'schiefer', name: { de: 'Tischtuch „Schiefer“', en: 'Tablecloth “Slate”' } },
  { at: 58, kind: 'avatar', id: 'phoenix', name: { de: 'Avatar Phönix', en: 'Phoenix avatar' } },
  { at: 65, kind: 'prop', id: 'fernrohr', w: 48, h: 43, name: { de: 'Fernrohr', en: 'Telescope' } },
  { at: 75, kind: 'prop', id: 'helm', w: 36, h: 44, name: { de: 'Ritterhelm', en: 'Knight’s helmet' } },
  { at: 90, kind: 'prop', id: 'pokal', w: 40, h: 43, name: { de: 'Pokal der Kammer', en: 'Chamber trophy' } },
  { at: 105, kind: 'back', id: 'laub', name: { de: 'Kartenrücken „Herbstlaub“', en: 'Card back “Autumn leaves”' } },
  { at: 120, kind: 'cloth', id: 'koralle', name: { de: 'Tischtuch „Koralle“', en: 'Tablecloth “Coral”' } },
  { at: 140, kind: 'avatar', id: 'krake', name: { de: 'Avatar Krake', en: 'Octopus avatar' } },
  { at: 165, kind: 'prop', id: 'schneekugel', w: 38, h: 44, name: { de: 'Schneekugel', en: 'Snow globe' } },
  { at: 190, kind: 'back', id: 'sonnenrad', name: { de: 'Kartenrücken „Sonnenrad“', en: 'Card back “Sun wheel”' } },
  { at: 220, kind: 'avatar', id: 'loewe', name: { de: 'Avatar Löwe', en: 'Lion avatar' } },
  { at: 255, kind: 'prop', id: 'schatztruhe', w: 44, h: 41, name: { de: 'Schatztruhe', en: 'Treasure chest' } },
  { at: 300, kind: 'prop', id: 'krone', w: 46, h: 45, name: { de: 'Krone der Kammer', en: 'Crown of the chamber' } },
];
export const pictureOf = (r) => ({ prop: `assets/props/${r.id}.png`, avatar: `assets/avatars/${r.id}.png`, back: `assets/backs/${r.id}.png` })[r.kind] || null;

/* --- Erfolge --- */
export const TIERS = [{ id: 'bronze', wins: 1 }, { id: 'silber', wins: 5 }, { id: 'gold', wins: 25 }];
const PATIENCES = ['solitaer', 'freecell', 'spider', 'pyramide'];
/* Regalgruppen mit mehr als den vier Patiencen: Wer dort jedes Spiel einmal gewinnt, bekommt ein eigenes Siegel. */
const GROUPS = [
  ['stich', 'Stich für Stich', 'Trick by trick', 'Gewinne in jedem Stichspiel im Regal einmal.', 'Win every trick-taking game on the shelf once.'], ['ablegen', 'Leere Hände', 'Empty hands', 'Gewinne in jedem Spiel aus „Ablegen und Loswerden“ einmal.', 'Win every game from “Shedding” once.'],
  ['sammeln', 'Sammlerstück', 'Collector’s item', 'Gewinne in jedem Spiel aus „Sammeln und Auslegen“ einmal.', 'Win every game from “Collecting and melding” once.'], ['casino', 'Volles Haus', 'Full house', 'Gewinne in jedem Spiel aus „Am Spieltisch“ einmal.', 'Win every game from “Casino and poker” once.'],
  ['familie', 'Familienmeister', 'Family champion', 'Gewinne in jedem Spiel aus „Für die ganze Familie“ einmal.', 'Win every game from “Family games” once.'],
];
const E = (id, group, need, now, nameDe, nameEn, textDe, textEn) => ({ id, group, need, now, name: { de: nameDe, en: nameEn }, text: { de: textDe, en: textEn } });
/* now(c) sagt, wie weit man ist, need, wann es geschafft ist. Gruppen: alle (roter Stern), tag (blaue Sonne), lernen (grünes Buch). */
export const GENERAL = [
  E('sieg', 'alle', 1, (c) => c.wins, 'Erster Sieg', 'First win', 'Gewinne eine Partie.', 'Win a game.'),
  E('probiert', 'alle', 5, (c) => c.played, 'Auf den Geschmack gekommen', 'Getting a taste for it', 'Spiele fünf verschiedene Spiele zu Ende.', 'Finish five different games.'),
  E('querbeet', 'alle', 12, (c) => c.played, 'Quer durchs Regal', 'Across the shelf', 'Spiele zwölf verschiedene Spiele zu Ende.', 'Finish twelve different games.'),
  E('alle', 'alle', (c) => c.games, (c) => c.played, 'Das ganze Regal', 'The whole shelf', 'Spiele jedes spielbare Buch einmal zu Ende.', 'Finish every playable book once.'),
  E('vielseitig', 'alle', 5, (c) => c.won, 'Vielseitig', 'Versatile', 'Gewinne in fünf verschiedenen Spielen.', 'Win in five different games.'),
  E('meister', 'alle', 15, (c) => c.won, 'In allen Farben zu Hause', 'At home in every suit', 'Gewinne in fünfzehn verschiedenen Spielen.', 'Win in fifteen different games.'),
  E('meister30', 'alle', 30, (c) => c.won, 'Dreißig auf einen Streich', 'Thirty at a stroke', 'Gewinne in dreißig verschiedenen Spielen.', 'Win in thirty different games.'),
  E('allesieger', 'alle', (c) => c.games, (c) => c.won, 'Herr der Kammer', 'Ruler of the chamber', 'Gewinne in jedem Spiel im Regal einmal.', 'Win every game on the shelf once.'),
  E('gruppen', 'alle', (c) => c.kinds.all, (c) => c.kinds.won, 'Von allem etwas', 'A bit of everything', 'Gewinne in jeder Gruppe des Regals ein Spiel.', 'Win a game from every section of the shelf.'),
  ...GROUPS.map(([id, ...words]) => E(`gruppe${id}`, 'alle', (c) => c.kinds[id]?.games || 1, (c) => c.kinds[id]?.won || 0, ...words)),
  E('patiencen', 'alle', 4, (c) => c.patience, 'Geduldsfaden aus Stahl', 'Nerves of steel', 'Löse Solitär, FreeCell, Spider und Pyramide je einmal.', 'Solve Solitaire, FreeCell, Spider and Pyramid once each.'),
  E('serie3', 'alle', 3, (c) => c.streak, 'Lauf gehabt', 'On a roll', 'Gewinne drei Partien desselben Spiels hintereinander.', 'Win three games of the same game in a row.'),
  E('serie7', 'alle', 7, (c) => c.streak, 'Nicht zu bremsen', 'Unstoppable', 'Gewinne sieben Partien desselben Spiels hintereinander.', 'Win seven games of the same game in a row.'),
  E('stark', 'alle', 1, (c) => c.strong, 'Starke Gesellschaft', 'Strong company', 'Gewinne eine Partie mit mindestens einem starken Gegner am Tisch.', 'Win a game with at least one strong opponent at the table.'),
  E('stark10', 'alle', 10, (c) => c.strong, 'Schreck der Stammgäste', 'Terror of the regulars', 'Gewinne zehn Partien gegen starke Gegner.', 'Win ten games against strong opponents.'),
  E('profi', 'alle', 1, (c) => c.profi, 'Profi geschlagen', 'Beat the pro', 'Gewinne eine Partie mit mindestens einem Profi am Tisch.', 'Win a game with at least one pro at the table.'),
  E('profi10', 'alle', 10, (c) => c.profi, 'Selbst ein Profi', 'A pro yourself', 'Gewinne zehn Partien gegen Profis.', 'Win ten games against pros.'),
  E('besonders25', 'alle', 25, (c) => c.feats, 'Mit Köpfchen', 'Using your head', 'Schaffe 25 besondere Leistungen in den Spielen.', 'Achieve 25 special feats in the games.'),
  E('besonders100', 'alle', 100, (c) => c.feats, 'Wandelnde Legende', 'A living legend', 'Schaffe 100 besondere Leistungen in den Spielen.', 'Achieve 100 special feats in the games.'),
  E('turnier', 'alle', 1, (c) => c.told.turnier, 'Im Turnier', 'Tournament player', 'Spiele ein Turnier bis zum Ende mit.', 'Play a tournament through to the end.'),
  E('turniersieg', 'alle', 1, (c) => c.told.turniersieg, 'Turniersieger', 'Tournament winner', 'Gewinne ein Turnier.', 'Win a tournament.'),
  E('tischrunde', 'alle', 1, (c) => c.told.tischrunde, 'Unser Stammtisch', 'Our regular table', 'Gründe eine feste Tischrunde.', 'Found a regular table with others.'),
  E('blind', 'alle', 1, (c) => c.clean, 'Ohne Netz', 'No safety net', 'Gewinne mit Spielhilfe „Aus“ oder „Foul“, ohne einen falschen Zug.', 'Win with game help on “Off” or “Foul” without a single wrong move.'),
  E('partien25', 'alle', 25, (c) => c.total, 'Stammgast', 'Regular', 'Spiele 25 Partien zu Ende.', 'Finish 25 games.'),
  E('partien100', 'alle', 100, (c) => c.total, 'Hausinventar', 'Part of the furniture', 'Spiele 100 Partien zu Ende.', 'Finish 100 games.'),
  E('partien500', 'alle', 500, (c) => c.total, 'Die Kammer lebt', 'Living in the chamber', 'Spiele 500 Partien zu Ende.', 'Finish 500 games.'),
  E('geld500', 'alle', 500, (c) => c.purse, 'Gut gefüllte Börse', 'A full purse', 'Besitze 500 Münzen auf einmal.', 'Own 500 coins at once.'),
  E('geld2000', 'alle', 2000, (c) => c.purse, 'Schatzkammer', 'Treasure chamber', 'Besitze 2000 Münzen auf einmal.', 'Own 2000 coins at once.'),
  E('tag1', 'tag', 1, (c) => c.day.done, 'Tagewerk', 'A day’s work', 'Schaffe eine Tagesaufgabe.', 'Complete a daily challenge.'),
  E('tag2', 'tag', 1, (c) => c.day.both, 'Doppelter Stempel', 'Double stamp', 'Schaffe beide Aufgaben eines Tages am selben Tag.', 'Complete both challenges of a day on that day.'),
  E('tagserie3', 'tag', 3, (c) => c.day.best, 'Drei am Stück', 'Three in a row', 'Schaffe an drei Tagen in Folge eine Tagesaufgabe.', 'Complete a daily challenge three days in a row.'),
  E('tagserie7', 'tag', 7, (c) => c.day.best, 'Eine ganze Woche', 'A whole week', 'Schaffe an sieben Tagen in Folge eine Tagesaufgabe.', 'Complete a daily challenge seven days in a row.'),
  E('tagserie30', 'tag', 30, (c) => c.day.best, 'Kalender voll', 'Calendar full', 'Schaffe an dreißig Tagen in Folge eine Tagesaufgabe.', 'Complete a daily challenge thirty days in a row.'),
  E('taganhieb', 'tag', 10, (c) => c.day.first, 'Auf Anhieb', 'First try', 'Schaffe zehn Tagesaufgaben im ersten Versuch.', 'Complete ten daily challenges on the first try.'),
  E('tag50', 'tag', 50, (c) => c.day.done, 'Fünfzig Stempel', 'Fifty stamps', 'Schaffe fünfzig Tagesaufgaben. Nachgeholte zählen mit.', 'Complete fifty daily challenges. Caught-up ones count too.'),
  E('tag200', 'tag', 200, (c) => c.day.done, 'Zweihundert Stempel', 'Two hundred stamps', 'Schaffe zweihundert Tagesaufgaben. Nachgeholte zählen mit.', 'Complete two hundred daily challenges. Caught-up ones count too.'),
  E('tagdoppelt30', 'tag', 30, (c) => c.day.both, 'Goldener Monat', 'Golden month', 'Schaffe an dreißig Tagen beide Aufgaben am selben Tag.', 'Complete both challenges on the same day on thirty days.'),
  E('zusatz1', 'tag', 1, (c) => c.day.extra, 'Noch eins drauf', 'One better', 'Schaffe eine Zusatzaufgabe.', 'Complete a bonus challenge.'),
  E('zusatz25', 'tag', 25, (c) => c.day.extra, 'Fleißkärtchen', 'Gold star pupil', 'Schaffe 25 Zusatzaufgaben.', 'Complete 25 bonus challenges.'),
  E('lernen1', 'lernen', 1, (c) => c.lessons, 'Erste Stunde', 'First lesson', 'Beende eine Lektion in einem Tutorial.', 'Finish a lesson in a tutorial.'),
  E('lernen5', 'lernen', 5, (c) => c.learned, 'Wissbegierig', 'Eager to learn', 'Lerne in fünf verschiedenen Spielen mindestens eine Lektion.', 'Finish at least one lesson in five different games.'),
  E('lernen15', 'lernen', 15, (c) => c.learned, 'Lehrmeister', 'Scholar', 'Lerne in fünfzehn verschiedenen Spielen mindestens eine Lektion.', 'Finish at least one lesson in fifteen different games.'),
  E('tutorial10', 'lernen', 10, (c) => c.taught, 'Zehn Tutorials', 'Ten tutorials', 'Schließ in zehn Spielen das ganze Tutorial ab.', 'Finish the whole tutorial in ten games.'),
  E('tutorial25', 'lernen', 25, (c) => c.taught, 'Halbe Bibliothek', 'Half the library', 'Schließ in 25 Spielen das ganze Tutorial ab.', 'Finish the whole tutorial in 25 games.'),
  E('tutorial50', 'lernen', 50, (c) => c.taught, 'Ausgelernt', 'Fully trained', 'Schließ in fünfzig Spielen das ganze Tutorial ab.', 'Finish the whole tutorial in fifty games.'),
];
const LOOK = { alle: 'rot', tag: 'blau', lernen: 'gruen' };

/** Nur mitgelieferte Spiele geben Siegel. Was ein importiertes Paket meldet, zählt nicht. */
export const games = () => packs.all('game').filter((p) => !p.imported);
const extra = () => ({ strong: 0, profi: 0, clean: 0, wins: {}, games: {}, told: {}, ...read('zaehler', {}) });   // online: { wins, games } je Spiel, told: siehe tell()

/** Alles, was die Erfolge wissen wollen, in einem Rutsch. */
export function facts() {
  const x = extra(); const rows = games().map((p) => { const s = stats.get(p.id); return { id: p.id, kind: packs.catalog.find((b) => b.id === p.id)?.category || p.manifest.category || 'stich', wins: s.wins + (x.wins[p.id] || 0), games: s.games + (x.games[p.id] || 0), streak: s.bestStreak, lessons: read(`lessons.${p.id}`, []).length, course: p.lessons || 0 }; });
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0); const kinds = {}; for (const r of rows) { const k = kinds[r.kind] ||= { games: 0, won: 0 }; k.games += 1; k.won += r.wins > 0; } const all = Object.values(kinds); const got = read('erfolge', {});
  return {
    rows, games: rows.length, wins: sum('wins'), total: sum('games'), played: rows.filter((r) => r.games).length, won: rows.filter((r) => r.wins).length, streak: Math.max(0, ...rows.map((r) => r.streak)),
    patience: rows.filter((r) => r.wins && PATIENCES.includes(r.id)).length, kinds: { ...kinds, all: all.length, won: all.filter((k) => k.won).length }, strong: x.strong, profi: x.profi, clean: x.clean, told: { turnier: 0, turniersieg: 0, tischrunde: 0, ...x.told }, feats: games().reduce((n, p) => n + (p.manifest.feats || []).filter((f) => got[`${p.id}:${f.id}`]).length, 0),
    purse: purse.get(), day: tally(), lessons: sum('lessons'), learned: rows.filter((r) => r.lessons).length, taught: rows.filter((r) => r.course && r.lessons >= r.course).length,
  };
}

/** Die komplette Liste mit Stand: { id, look, group, game, name, text, now, need, at }. at: wann geschafft, sonst null. */
export function all(c = facts()) {
  const got = read('erfolge', {}); const out = [];
  for (const e of GENERAL) { const need = typeof e.need === 'function' ? e.need(c) : e.need; out.push({ id: e.id, group: e.group, look: LOOK[e.group], name: e.name, text: e.text, need, now: Math.min(need, e.now(c)), at: got[e.id] || null }); }
  for (const p of games()) {
    const wins = c.rows.find((r) => r.id === p.id)?.wins || 0; const title = p.manifest.name;
    for (const t of TIERS) { const id = `${p.id}.${t.id}`; const word = { bronze: { de: 'Bronze', en: 'bronze' }, silber: { de: 'Silber', en: 'silver' }, gold: { de: 'Gold', en: 'gold' } }[t.id]; const say = (l) => (typeof title === 'string' ? title : title[l] ?? title.en ?? title.de); out.push({ id, group: 'spiel', tier: t.id, look: t.id, game: p.id, name: { de: `${say('de')} in ${word.de}`, en: `${say('en')} in ${word.en}` }, text: { de: t.wins === 1 ? 'Gewinne einmal.' : `Gewinne ${t.wins}-mal.`, en: t.wins === 1 ? 'Win once.' : `Win ${t.wins} times.` }, need: t.wins, now: Math.min(t.wins, wins), at: got[id] || null }); }
    for (const f of p.manifest.feats || []) { const id = `${p.id}:${f.id}`; out.push({ id, group: 'spiel', look: 'rot', game: p.id, name: f.name, text: f.text, need: 1, now: got[id] ? 1 : 0, at: got[id] || null }); }
  }
  return out;
}
export const count = (list = all()) => list.filter((e) => e.at).length;

let known = null;   // Zahl der Siegel, damit Regal und Werkstatt nicht jedes Mal alles durchrechnen
export const seals = () => (known ??= count());
export const forget = () => { known = null; };
export const isOpen = (kind, id) => { const r = REWARDS.find((x) => x.kind === kind && x.id === id); return !r || seals() >= r.at; };
export const nextReward = (n = seals()) => REWARDS.find((r) => r.at > n) || null;
/** Höchste Stufe eines Spiels: bronze, silber, gold oder null. */
export function tierOf(game) { const got = read('erfolge', {}); return [...TIERS].reverse().find((t) => got[`${game}.${t.id}`])?.id || null; }

/** Trägt ein, was neu geschafft ist. Gibt { list, rewards } zurück: neue Erfolge und neu freigeschaltete Dinge. */
export function check(now = Date.now()) {
  const got = read('erfolge', {}); const list = all(); const fresh = list.filter((e) => !e.at && e.now >= e.need); const before = list.length - list.filter((e) => !e.at).length;
  if (fresh.length) { for (const e of fresh) { got[e.id] = now; e.at = now; } write('erfolge', got); }
  known = before + fresh.length; return { list: fresh, rewards: REWARDS.filter((r) => r.at > before && r.at <= known) };
}

/**
 * Nach jeder Runde am Tisch. feats: Leistungen, die das Spiel für diesen Sitz meldet. end: die Partie ist vorbei,
 * dann { won, strong, profi, clean, online } für die Zähler, die nicht in der Statistik stehen.
 */
export function award(pack, feats = [], end = null) {
  if (pack.imported) return { list: [], rewards: [] };
  const allowed = new Set((pack.manifest.feats || []).map((f) => f.id)); const got = read('erfolge', {}); const at = Date.now(); const news = [...new Set(feats)].filter((id) => allowed.has(id) && !got[`${pack.id}:${id}`]);
  const before = seals(); if (news.length) { for (const id of news) got[`${pack.id}:${id}`] = at; write('erfolge', got); }
  if (end) {
    const x = extra(); if (end.won && end.strong) x.strong += 1; if (end.won && end.profi) x.profi += 1; if (end.won && end.clean) x.clean += 1;
    if (end.online) { x.games = { ...x.games, [pack.id]: (x.games[pack.id] || 0) + 1 }; if (end.won) x.wins = { ...x.wins, [pack.id]: (x.wins[pack.id] || 0) + 1 }; } write('zaehler', x);
  }
  forget(); const more = check(at); const special = news.length ? all().filter((e) => news.some((id) => e.id === `${pack.id}:${id}`)) : [];
  return { list: [...special, ...more.list], rewards: REWARDS.filter((r) => r.at > before && r.at <= seals()) };
}

/**
 * Meldet, was außerhalb der Spiele geschieht: tell('turnier') nach einem zu Ende gespielten Turnier, tell('turniersieg') dazu, wenn man es
 * gewonnen hat, tell('tischrunde') nach dem Gründen einer Tischrunde. Zählt mit und gibt Neues zurück wie award(), zum Anzeigen mit newsLines() oder announce().
 */
export function tell(what) { const x = extra(); write('zaehler', { ...x, told: { ...x.told, [what]: (x.told[what] || 0) + 1 } }); forget(); return check(); }
