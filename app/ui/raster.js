/*
 * Bietkasten und Verlauf: viele Aktionen in einem festen Raster (view.box, action.cell) und wer was gesagt hat (view.log).
 * Beides kennt keine Spielregeln, siehe docs/PAKETFORMAT.md, Abschnitt 3.4.
 */
import { h } from '../dom.js';
import { tr } from '../i18n.js';
import { sheet, suitIcon, btn } from './common.js';

/** Das Raster über den Knöpfen. Felder ohne Aktion sind gesperrt, bleiben aber lesbar an ihrem Platz. */
export function bidBox(table) {
  const v = table.view; const { box } = v; if (!box || v.result) return null;
  const at = new Map([...table.legal, ...(v.tries || []).filter((x) => x.id[0] === '!')].filter((a) => a.cell).map((a) => [a.cell.join(), a])); if (!at.size) return null;
  const words = box.rows.some((r) => table.text(r.label).length > 2);          // lange Zeilennamen stehen links, kurze mit im Feld
  const turned = table.flat() && !words; const { rows, cols } = box;           // flaches Querformat: Zeilen und Spalten tauschen, dann wird es niedriger
  const cell = (r, c) => {
    const a = at.get(`${r},${c}`); const col = cols[c]; const name = a ? table.text(a.label) : `${table.text(rows[r].label)} ${table.text(col.label)}`; const wish = a && table.lesson && table.wanted.has(a.id); const free = a && !(a.id[0] === '!' && !table.plain);
    return h(`button.cell${col.icon ? `.s${col.icon}` : ''}${a && (table.choice === a.id || a.selected) ? '.on' : ''}${a && table.tipCard === a.id ? '.tip' : ''}${wish ? '.want' : ''}`, { type: 'button', disabled: !free, 'aria-label': free ? name : tr(`${name}, gesperrt`, `${name}, not available`), 'data-id': a?.id, onclick: (e) => table.push(a, e) }, !words && h('b', table.text(rows[r].label)), col.icon ? suitIcon(col.icon) : h('span', table.text(col.short || col.label)));
  };
  const lines = turned ? cols.map((_, c) => rows.map((__, r) => cell(r, c))) : rows.map((_, r) => [words && h('span.rowname', table.text(rows[r].label)), ...cols.map((__, c) => cell(r, c))]);
  return h(`div.bidbox${words ? '.words' : ''}${turned ? '.turned' : ''}`, { role: 'group', 'aria-label': table.text(box.label || ''), style: { '--cols': String(turned ? rows.length : cols.length) } }, lines.flat().filter(Boolean));
}

const said = (table, c) => [table.text(table.flat() && c.short || c.text), c.icon && suitIcon(c.icon)];
/** Der Verlauf als kleine Tafel auf dem Tisch: eine Spalte je Sitz, in der Reihenfolge am Tisch, man selbst rechts. */
export function logBoard(table) {
  const { log } = table.view; const n = table.view.table.players; const order = Array.from({ length: n }, (_, i) => (table.me + 1 + i) % n); if (log.grid) return gridBoard(table, order); const first = log.cells[0]?.seat ?? log.first ?? order[0];
  const cells = [...Array.from({ length: order.indexOf(first) }, () => h('span')), ...log.cells.map((c, i) => h(`span.said${c.tone ? `.${c.tone}` : ''}${i === log.cells.length - 1 ? '.last' : ''}`, said(table, c)))]; const next = table.view.turns[0]; if (log.live && next != null && !table.view.result) cells.push(h('span.said.next', '?'));
  return h('button.verlauf', { type: 'button', style: { '--cols': String(n) }, 'aria-label': `${table.text(log.title)}. ${tr('Antippen erklärt jeden Schritt.', 'Tap to have every step explained.')}`, onclick: () => showLog(table) },
    h('span.heads', order.map((s) => h(`span${s === table.me ? '.self' : ''}`, s === table.me ? tr('Du', 'You') : table.seat(s).name))), h('span.cells', cells));
}
/** Übersicht statt Verlauf (log.grid): eine Zeile je Sache, eine Spalte je Sitz. Der Verlauf selbst steht hinter dem Tipp. */
function gridBoard(table, order) {
  const { log } = table.view; const cells = log.grid.rows.flatMap((r) => [h('span.rowname', table.text(r.label)), ...order.map((s) => { const c = r.cells[s]; return h(`span.said${c?.tone ? `.${c.tone}` : ''}`, c && said(table, c)); })]);
  return h('button.verlauf.grid', { type: 'button', style: { '--cols': String(order.length) }, 'aria-label': `${table.text(log.title)}. ${tr('Antippen erklärt jeden Schritt.', 'Tap to have every step explained.')}`, onclick: () => showLog(table) },
    h('span.heads', h('span'), order.map((s) => h(`span${s === table.me ? '.self' : ''}`, s === table.me ? tr('Du', 'You') : table.seat(s).name))), h('span.cells', cells));
}
/** Derselbe Verlauf zum Nachlesen, mit Erklärung zu jedem Schritt. */
export function showLog(table) {
  const { log } = table.view; if (!log) return; const s = sheet(table.text(log.title));
  if (!log.cells.length) s.body.append(h('p.note', tr('Noch hat niemand etwas gesagt.', 'Nobody has said anything yet.')));
  s.body.append(h('ol.logbook', log.cells.map((c) => h('li', h('img.portrait', { src: table.seat(c.seat).url, alt: '' }), h('span.what', h('span.who', c.seat === table.me ? tr('Du', 'You') : table.seat(c.seat).name, h(`b${c.tone ? `.${c.tone}` : ''}`, c.icon && suitIcon(c.icon), table.text(c.name || c.text))), c.info && h('small', table.text(c.info))))))); s.footer(btn(tr('Zurück zum Tisch', 'Back to the table'), () => s.close(), 'gold'));
}
