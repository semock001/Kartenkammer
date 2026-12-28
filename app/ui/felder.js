/*
 * Setzfelder auf dem Tuch (view.fields, action.field) und die Perlen der letzten Ergebnisse (view.beads).
 * Beides kennt keine Spielregeln, siehe docs/PAKETFORMAT.md, Abschnitt 3.4.
 */
import { h } from '../dom.js';
import { tr, num } from '../i18n.js';
import { sheet, btn } from './common.js';
import { textScale } from '../store.js';

/** Felder zum Setzen: feste Plätze mit Name, Quote und eigenen Münzen. Ein Tipp gilt sofort, Felder ohne Aktion bleiben lesbar. */
export function betFields(table) {
  const { fields, result } = table.view; if (!fields || result) return null; const at = new Map(table.legal.filter((a) => a.field).map((a) => [a.field, a]));
  const cell = (f) => {
    const a = at.get(f.id); const want = a && table.lesson && table.wanted.has(a.id); const stake = f.stake ? tr(`, dein Einsatz ${f.stake}`, `, your stake ${f.stake}`) : ''; const label = table.text(f.label); const note = table.text(f.note || '');
    return h(`button.feld.${f.tone || 'muted'}${f.stake ? '.laid' : ''}${f.hit ? '.hit' : ''}${a && table.tipCard === a.id ? '.tip' : ''}${want ? '.want' : ''}${table.pointed?.has(f.id) && table.lesson ? '.point' : ''}`, { type: 'button', disabled: !a, 'data-id': a?.id, 'aria-label': `${a ? table.text(a.label || f.label) : label}${note && `, ${note}`}${stake}${f.hit ? tr(', hat gewonnen', ', has won') : ''}`, onclick: (e) => table.push(a, e) },
      h('b', label), note && h('small', note), f.stake ? h('span.bet', h('span.pile', table.pile(f.stake, 3)), num(f.stake)) : null);
  };
  return h('div.felder', { role: 'group', 'aria-label': table.text(fields.label || '') }, fields.rows.map((row, i) => h(`div.zeile${i ? '.klein' : ''}${row.length > 4 ? '.viele' : ''}`, row.map(cell))));
}

/**
 * Reihenfolge unten am Tisch: Hilfe, Aufforderung, Jetons, Felder, dann Guthaben und Knöpfe. Die letzte Zeile ist immer gleich
 * hoch, damit die Felder an ihrem Platz bleiben, wenn die Knöpfe verschwinden.
 */
export function betRows(top, fields) {
  const acts = top.filter((x) => x.classList.contains('acts')); const chips = top.filter((x) => x.classList.contains('row')); const buttons = acts.toSorted((a, b) => a.classList.contains('side') - b.classList.contains('side')).flatMap((x) => [...x.querySelectorAll('.btn')]); const coins = buttons.filter((x) => x.querySelector('.jeton'));
  return [...top.filter((x) => !acts.includes(x) && !chips.includes(x)).reverse(), coins.length ? h('div.acts.jetons', coins) : null, fields, h('div.acts.fuss', chips, buttons.filter((x) => !coins.includes(x)))].filter(Boolean);
}

const bead = (table, k, last) => h(`i.${k.tone || 'muted'}${last ? '.last' : ''}`, table.text(k.text));
/** Die letzten Ergebnisse als Perlen, das neueste rechts. So viele, wie passen, der Rest steht hinter einem Tipp. */
export function beadRow(table) {
  const { beads } = table.view; const all = [...beads.row]; const css = getComputedStyle(table.info); const room = Math.max(120, table.info.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)) - 12;
  const per = Math.max(4, Math.floor(room / (23 * textScale() + 3))); const list = all.slice(-per * (room < innerWidth * 0.6 && innerHeight > 480 ? 3 : 1)); const empty = Math.max(0, per - list.length);
  const says = list.slice(-6).map((x) => table.text(beads.kinds[x].name)).join(', ');
  return h('button.perlen', { type: 'button', 'aria-label': `${table.text(beads.label)}: ${says || tr('noch keine', 'none yet')}`, onclick: () => showBeads(table) }, list.map((x, i) => bead(table, beads.kinds[x], i === list.length - 1)), Array.from({ length: empty }, () => h('i.leer')));
}
function showBeads(table) {
  const { beads } = table.view; const all = [...beads.row]; const s = sheet(table.text(beads.label));
  s.body.append(h('div.perlen.gross', all.length ? all.map((x, i) => bead(table, beads.kinds[x], i === all.length - 1)) : h('span', tr('Noch keine Ergebnisse', 'No results yet'))),
    h('div.perlen.summe', Object.entries(beads.kinds).map(([k, b]) => h('span', bead(table, b), `${table.text(b.name)}: ${all.filter((x) => x === k).length}`))), beads.note ? h('p.note', table.text(beads.note)) : '');
  s.footer(btn(tr('Zurück zum Tisch', 'Back to the table'), () => s.close(), 'gold'));
}
