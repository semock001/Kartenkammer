/* Erfolge ansehen, Belohnungen benutzen, Neues am Tisch und im Regal melden. Was zählt, steht in ../erfolge.js. */
import { h, fill } from '../dom.js';
import { tr, tx, num } from '../i18n.js';
import { settings, setSetting } from '../store.js';
import * as packs from '../packs.js';
import { play } from '../audio.js';
import { clothColors } from '../backdrop.js';
import { REWARDS, all, check, count, nextReward, pictureOf, games, tierOf, seals } from '../erfolge.js';
import { sheet, chips, toast } from './common.js';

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

export function openAchievements(app, game) {
  const s = sheet(tr('Erfolge', 'Achievements'), { wide: true }); const list = all(); const n = count(list); const next = nextReward(n); let tab = game ? 'spiel' : 'alle';
  const track = h('div.track', { role: 'list', tabindex: '0', 'aria-label': tr('Belohnungen', 'Rewards') }); const box = h('div.stack-v');
  const drawTrack = () => fill(track, REWARDS.map((r) => {
    const open = n >= r.at; const use = open && r.kind !== 'prop'; const on = inUse(r); const state = open ? (r.kind === 'prop' ? tr('steht im Regal', 'on your shelf') : on ? tr('in Benutzung', 'in use') : tr('benutzen', 'use')) : tr(`ab ${r.at} Siegeln`, `at ${r.at} seals`);
    return h(`${use ? 'button' : 'div'}.reward${open ? '.open' : ''}${on ? '.on' : ''}${r === next ? '.next' : ''}`, { role: 'listitem', type: use ? 'button' : null, onclick: use ? () => { play('tap'); setSetting(KEY[r.kind], on ? { cloth: 'filz', back: '', avatar: packs.AVATARS[0] }[r.kind] : r.id); drawTrack(); } : null }, h('span.pic', rewardPic(r)), h('b', tx(r.name)), h('small', state));
  }));
  const row = (e) => h(`div.feat${e.at ? '.got' : ''}`, sealImg(e.at ? e.look : 'leer'), h('div', h('b', tx(e.name)), h('small', tx(e.text)), !e.at && e.need > 1 && h('span.bar-t', h('i', { style: { width: `${(e.now / e.need) * 100}%` } }))), h('span.when', e.at ? new Date(e.at).toLocaleDateString(settings.lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'numeric', year: '2-digit' }) : e.need > 1 ? tr(`${num(e.now)} von ${num(e.need)}`, `${num(e.now)} of ${num(e.need)}`) : ''));
  const gameRow = (p) => { const mine = list.filter((e) => e.game === p.id); const d = h('details.feats', { open: p.id === game }, h('summary', h('b', tx(p.manifest.name)), h('span.dots', mine.map((e) => (e.at ? sealImg(e.look, true) : h('i.none')))), h('span.when', tr(`${count(mine)} von ${mine.length}`, `${count(mine)} of ${mine.length}`))), mine.map(row)); if (p.id === game) requestAnimationFrame(() => d.scrollIntoView({ block: 'center' })); return d; };
  const draw = () => fill(box, tab === 'spiel' ? games().slice().sort((a, b) => tx(a.manifest.name).localeCompare(tx(b.manifest.name))).map(gameRow) : list.filter((e) => e.group === tab).map(row));
  s.body.append(h('p.seal-sum', h('b', tr(`${num(n)} von ${num(list.length)} Siegeln.`, `${num(n)} of ${num(list.length)} seals.`)), next ? tr(` Noch ${next.at - n}, dann bekommst du: ${tx(next.name)}.`, ` ${next.at - n} more and you get: ${tx(next.name)}.`) : tr(' Du hast alles freigeschaltet.', ' You have unlocked everything.')), track,
    chips([{ value: 'alle', label: tr('Allgemein', 'General') }, { value: 'spiel', label: tr('Spiele', 'Games') }, { value: 'tag', label: tr('Tagesaufgabe', 'Daily') }, { value: 'lernen', label: tr('Lernen', 'Learning') }], tab, (v) => { tab = v; draw(); }, tr('Bereich', 'Section')), box);
  drawTrack(); draw(); requestAnimationFrame(() => { const el = track.querySelector('.next'); if (el) track.scrollLeft = el.offsetLeft - track.clientWidth / 2 + el.offsetWidth / 2; });
}

/** Neues in der Abrechnung: höchstens drei Erfolge ausführlich, dazu jede Belohnung. */
export function newsLines({ list, rewards }) {
  const best = list.slice().sort((a, b) => (b.look === 'rot') - (a.look === 'rot')).slice(0, 3);
  return [...best.map((e) => h('div.v-news', sealImg(e.look), h('div', h('b', tr(`Neuer Erfolg: ${tx(e.name)}`, `New achievement: ${tx(e.name)}`)), h('small', tx(e.text))))),
    list.length > 3 && h('p.note', { style: { textAlign: 'center' } }, tr(`Und ${list.length - 3} weitere neue Erfolge.`, `And ${list.length - 3} more new achievements.`)),
    ...rewards.map((r) => h('div.v-news.gift', h('span.pic', rewardPic(r)), h('div', h('b', tr(`Freigeschaltet: ${tx(r.name)}`, `Unlocked: ${tx(r.name)}`)), h('small', r.kind === 'prop' ? tr('Steht ab jetzt oben auf deinem Regal.', 'It now stands on top of your shelf.') : tr('Du kannst es unter „Erfolge“ benutzen.', 'You can use it under “Achievements”.')))))].filter(Boolean);
}
/** Beim Betreten der Kammer: Was ist inzwischen geschafft (Tutorials, ältere Statistik)? */
export function greet() {
  const { list, rewards } = check(); if (!list.length) return;
  if (list.length > 2) toast(tr(`Du hast ${list.length} neue Erfolge. Sieh sie dir auf der Startseite unter „Erfolge“ an.`, `You have ${list.length} new achievements. See them on the home page under “Achievements”.`)); else for (const e of list) toast(tr(`Neuer Erfolg: ${tx(e.name)}`, `New achievement: ${tx(e.name)}`));
  for (const r of list.length > 2 ? [] : rewards) toast(tr(`Freigeschaltet: ${tx(r.name)}`, `Unlocked: ${tx(r.name)}`));
}

/** Kleine Siegelreihe für die Buchseite. */
export function bookSeals(app, game) {
  const mine = all().filter((e) => e.game === game); return h('button.dots', { type: 'button', 'aria-label': tr(`Erfolge: ${count(mine)} von ${mine.length}`, `Achievements: ${count(mine)} of ${mine.length}`), onclick: () => { play('tap'); openAchievements(app, game); } }, mine.map((e) => (e.at ? sealImg(e.look, true) : h('i.none'))));
}
export const tierSeal = (game) => { const t = tierOf(game); return t && sealImg(t, true); };
