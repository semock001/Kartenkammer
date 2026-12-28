/* Erfolge ansehen, Belohnungen benutzen, Neues am Tisch und im Regal melden. Was zählt, steht in ../erfolge.js. */
import { h, fill } from '../dom.js';
import { tr, tx, num } from '../i18n.js';
import { settings, setSetting } from '../store.js';
import * as packs from '../packs.js';
import { play } from '../audio.js';
import { clothColors } from '../backdrop.js';
import { REWARDS, TIERS, all, check, count, nextReward, pictureOf, games, tierOf, seals } from '../erfolge.js';
import { sheet, chips, toast } from './common.js';
import { CATEGORIES } from './shelf.js';

export const sealImg = (look, small) => h(`img.pix.seal${small ? '.small' : ''}`, { src: `assets/seals/${look}${small ? '-klein' : ''}.png`, alt: '' });
const swatch = (id) => { const [a, b, c] = clothColors(id); return h('span.cloth', { style: { background: `repeating-linear-gradient(115deg, ${a} 0 8px, ${b} 8px 16px, ${c} 16px 18px, ${b} 18px 26px)` } }); };
export const rewardPic = (r) => (r.kind === 'cloth' ? swatch(r.id) : h(`img.pix.${r.kind}`, { src: pictureOf(r), alt: '' }));
const KEY = { cloth: 'table', back: 'back', avatar: 'avatar' };
const inUse = (r) => r.kind !== 'prop' && settings[KEY[r.kind]] === r.id;

/** Fortschritt für die Startseite: wie viele Siegel, was als Nächstes kommt. */
export function sealBar(app) {
  const n = seals(); const next = nextReward(n); const last = [...REWARDS].reverse().find((r) => r.at <= n)?.at || 0; const part = next ? (n - last) / (next.at - last) : 1;
  return h('button.seals', { type: 'button', onclick: () => openAchievements(app) }, sealImg(n ? 'rot' : 'leer'), h('span.what', h('b', tr('Erfolge', 'Achievements')), h('small', next ? tr(`${num(n)} Siegel, noch ${next.at - n} bis zur Belohnung`, `${num(n)} ${n === 1 ? 'seal' : 'seals'}, ${next.at - n} to the next reward`) : tr(`${num(n)} Siegel, alles freigeschaltet`, `${num(n)} seals, everything unlocked`)), h('span.bar-t', h('i', { style: { width: `${Math.max(3, part * 100)}%` } }))), next && h('span.next', rewardPic(next)));
}

const opened = new Set();   // aufgeklappte Regalgruppen, solange die Seite offen ist
export function openAchievements(app, game) {
  const s = sheet(tr('Erfolge', 'Achievements'), { wide: true }); const list = all(); const n = count(list); const next = nextReward(n); let tab = game ? 'spiel' : 'alle';
  const track = h('div.track', { role: 'list', tabindex: '0', 'aria-label': tr('Belohnungen', 'Rewards') }); const box = h('div.stack-v');
  const drawTrack = () => fill(track, REWARDS.map((r) => {
    const open = n >= r.at; const use = open && r.kind !== 'prop'; const on = inUse(r); const state = open ? (r.kind === 'prop' ? tr('steht im Regal', 'on your shelf') : on ? tr('in Benutzung', 'in use') : tr('benutzen', 'use')) : tr(`ab ${r.at} Siegeln`, `at ${r.at} seals`);
    return h(`${use ? 'button' : 'div'}.reward${open ? '.open' : ''}${on ? '.on' : ''}${r === next ? '.next' : ''}`, { role: 'listitem', type: use ? 'button' : null, onclick: use ? () => { play('tap'); setSetting(KEY[r.kind], on ? { cloth: 'filz', back: '', avatar: packs.AVATARS[0] }[r.kind] : r.id); drawTrack(); } : null }, h('span.pic', rewardPic(r)), h('b', tx(r.name)), h('small', state));
  }));
  const when = (at) => new Date(at).toLocaleDateString(settings.lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'numeric', year: '2-digit' }); const share = (now, need) => tr(`${num(now)} von ${num(need)}`, `${num(now)} of ${num(need)}`); const bar = (part) => h('span.bar-t', h('i', { style: { width: `${part * 100}%` } }));
  const row = (e) => h(`div.feat${e.at ? '.got' : ''}`, sealImg(e.at ? e.look : 'leer'), h('div', h('b', tx(e.name)), h('small', tx(e.text)), !e.at && e.need > 1 && bar(e.now / e.need)), h('span.when', e.at ? when(e.at) : e.need > 1 ? share(e.now, e.need) : ''));
  /** Bronze, Silber und Gold in einer Zeile: das höchste geschaffte Siegel und was bis zum nächsten fehlt. */
  const tiers = (mine) => {
    const steps = mine.filter((e) => e.tier); const best = steps.findLast((e) => e.at); const next = steps.find((e) => !e.at); const wins = (k) => tr(`${k} ${k === 1 ? 'Sieg' : 'Siege'}`, `${k} ${k === 1 ? 'win' : 'wins'}`);
    return h(`div.feat${best ? '.got' : ''}`, sealImg(best ? best.look : 'leer'), h('div', h('b', tr('Siege', 'Wins')), h('small', TIERS.map((x, i) => `${{ bronze: tr('Bronze', 'Bronze'), silber: tr('Silber', 'Silver'), gold: 'Gold' }[x.id]} ${tr('ab', 'from')} ${i ? x.wins : wins(x.wins)}`).join(', ')), next && bar(next.now / next.need)), h('span.when', next ? share(next.now, next.need) : when(best.at)));
  };
  const gameRow = (p) => {
    const mine = list.filter((e) => e.game === p.id); const got = count(mine); const head = h('summary', h('b', tx(p.manifest.name)), h('span.dots', mine.map((e) => (e.at ? sealImg(e.look, true) : h('i.none')))), bar(got / mine.length), h('span.when', share(got, mine.length)));
    const d = h('details.feats', { open: p.id === game }, head); const fill1 = () => { if (d.children.length < 2) d.append(tiers(mine), ...mine.filter((e) => !e.tier).map(row)); };   // erst beim Aufklappen, sonst wären es mehrere hundert Zeilen
    if (p.id === game) { fill1(); requestAnimationFrame(() => d.scrollIntoView({ block: 'center' })); } else d.addEventListener('toggle', fill1, { once: true }); return d;
  };
  /** Die Spiele nach den Gruppen im Regal. Offen ist die Gruppe des Spiels, von dem man kommt, sonst merkt sich die Seite, was offen war. */
  const groups = () => {
    const kindOf = (p) => packs.catalog.find((b) => b.id === p.id)?.category || p.manifest.category || 'stich'; const here = game && kindOf(packs.game(game));
    return CATEGORIES.map(([key, title]) => {
      const own = games().filter((p) => kindOf(p) === key).sort((a, b) => tx(a.manifest.name).localeCompare(tx(b.manifest.name))); if (!own.length) return null; const mine = list.filter((e) => own.some((p) => p.id === e.game)); const got = count(mine); const d = h('details.group', { open: key === here || opened.has(key) }, h('summary', h('b', title()), h('span.when', share(got, mine.length)), bar(got / mine.length)));
      const inside = () => { if (d.children.length < 2) d.append(h('div.stack-v', own.map(gameRow))); }; if (d.open) inside(); d.addEventListener('toggle', () => { inside(); if (d.open) opened.add(key); else opened.delete(key); }); return d;
    });
  };
  /** Offenes zuerst, und zwar das, wovon am wenigsten fehlt. Geschafftes darunter, das Neueste oben. */
  const plain = (part) => {
    const open = part.filter((e) => !e.at).sort((a, b) => b.now / b.need - a.now / a.need); const got = part.filter((e) => e.at).sort((a, b) => b.at - a.at);
    return [open.length > 0 && h('div.rows', open.map(row)), got.length > 0 && h('h3.section-t', tr(`Geschafft: ${got.length}`, `Done: ${got.length}`)), got.length > 0 && h('div.rows', got.map(row))];
  };
  const draw = () => fill(box, tab === 'spiel' ? groups() : plain(list.filter((e) => e.group === tab)));
  s.body.append(h('p.seal-sum', h('b', tr(`${num(n)} von ${num(list.length)} Siegeln.`, `${num(n)} of ${num(list.length)} seals.`)), next ? tr(` Noch ${next.at - n}, dann bekommst du: ${tx(next.name)}.`, ` ${next.at - n} more and you get: ${tx(next.name)}.`) : tr(' Du hast alles freigeschaltet.', ' You have unlocked everything.')), track,
    chips([{ value: 'alle', label: tr('Allgemein', 'General') }, { value: 'spiel', label: tr('Spiele', 'Games') }, { value: 'tag', label: tr('Tagesaufgabe', 'Daily') }, { value: 'lernen', label: tr('Lernen', 'Learning') }], tab, (v) => { tab = v; draw(); }, tr('Bereich', 'Section')), box);
  drawTrack(); draw(); requestAnimationFrame(() => { const el = track.querySelector('.next'); if (el) track.scrollLeft = el.offsetLeft - track.clientWidth / 2 + el.offsetWidth / 2; });
}

/** Neues in der Abrechnung: höchstens drei Erfolge ausführlich, dazu jede Belohnung. */
export function newsLines({ list, rewards }) {
  const best = list.slice().sort((a, b) => (b.look === 'rot') - (a.look === 'rot')).slice(0, 3);
  return [...best.map((e) => h('div.v-news', sealImg(e.look), h('div', h('b', tr(`Neuer Erfolg: ${tx(e.name)}`, `New achievement: ${tx(e.name)}`)), h('small', tx(e.text))))),
    list.length > 3 && h('p.note', { style: { textAlign: 'center' } }, list.length === 4 ? tr('Und noch ein neuer Erfolg.', 'And one more new achievement.') : tr(`Und ${list.length - 3} weitere neue Erfolge.`, `And ${list.length - 3} more new achievements.`)),
    ...rewards.map((r) => h('div.v-news.gift', h('span.pic', rewardPic(r)), h('div', h('b', tr(`Freigeschaltet: ${tx(r.name)}`, `Unlocked: ${tx(r.name)}`)), h('small', r.kind === 'prop' ? tr('Steht ab jetzt oben auf deinem Regal.', 'It now stands on top of your shelf.') : tr('Du kannst es unter „Erfolge“ benutzen.', 'You can use it under “Achievements”.')))))].filter(Boolean);
}
/** Neues außerhalb des Tischs melden, z. B. announce(tell('turnier')). */
export function announce({ list, rewards }) {
  if (!list.length) return;
  if (list.length > 2) toast(tr(`Du hast ${list.length} neue Erfolge. Sieh sie dir auf der Startseite unter „Erfolge“ an.`, `You have ${list.length} new achievements. See them on the home page under “Achievements”.`)); else for (const e of list) toast(tr(`Neuer Erfolg: ${tx(e.name)}`, `New achievement: ${tx(e.name)}`));
  for (const r of list.length > 2 ? [] : rewards) toast(tr(`Freigeschaltet: ${tx(r.name)}`, `Unlocked: ${tx(r.name)}`));
}
/** Beim Betreten der Kammer: Was ist inzwischen geschafft (Tutorials, ältere Statistik)? */
export const greet = () => announce(check());

/** Kleine Siegelreihe für die Buchseite. */
export function bookSeals(app, game) {
  const mine = all().filter((e) => e.game === game); return h('button.dots', { type: 'button', 'aria-label': tr(`Erfolge: ${count(mine)} von ${mine.length}`, `Achievements: ${count(mine)} of ${mine.length}`), onclick: () => { play('tap'); openAchievements(app, game); } }, mine.map((e) => (e.at ? sealImg(e.look, true) : h('i.none'))));
}
export const tierSeal = (game) => { const t = tierOf(game); return t && sealImg(t, true); };
