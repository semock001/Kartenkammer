/* Offene Tische filtern: nach Spiel, Plätzen, Spielhilfe und einzelnen Hausregeln. */
import { h, fill } from '../dom.js';
import { tr, tx } from '../i18n.js';
import { defaultOptions, optionOpen, playerCounts } from '../../core/runtime.js';
import { btn, chips, field, helpName, sheet, toggle } from './common.js';

export const emptyFilter = (game = '') => ({ game, seats: 0, help: '', free: false, open: false, usual: false, rules: {} });

/** Wie viele Bedingungen gelten (das Spiel zählt nicht mit, es steht daneben)? */
export const filterCount = (f) => (f.seats ? 1 : 0) + (f.help ? 1 : 0) + (f.free ? 1 : 0) + (f.open ? 1 : 0) + (f.usual ? 1 : 0) + Object.keys(f.rules).length;

/** Passt der Tisch? lobby.options nennt nur, was vom Üblichen abweicht, der Rest steht auf der Vorgabe. */
export function fits(lobby, f, manifest) {
  if (f.game && lobby.game !== f.game) return false;
  if (f.seats && lobby.players !== f.seats) return false;
  if (f.help && (lobby.help || 'frei') !== f.help) return false;
  if (f.free && (lobby.state !== 'open' || lobby.humans + lobby.bots >= lobby.players)) return false;
  if (f.open && lobby.locked) return false;
  const odd = lobby.options || {}; if (f.usual && Object.keys(odd).length) return false;
  if (!f.game || !manifest) return true; const usual = defaultOptions(manifest);
  return Object.entries(f.rules).every(([id, want]) => (odd[id] ?? usual[id]) === want);
}

export const gameSelect = (games, value, onchange) => h('select.select', { 'aria-label': tr('Spiel', 'Game'), onchange: (e) => onchange(e.target.value) }, h('option', { value: '', selected: !value }, tr('Alle Spiele', 'All games')), games.slice().sort((a, b) => tx(a.name).localeCompare(tx(b.name))).map((g) => h('option', { value: g.id, selected: g.id === value }, tx(g.name))));

/** Fenster mit allen Bedingungen. count(f) sagt, wie viele Tische gerade passen, done(f) übernimmt. */
export function openFilter(games, start, count, done) {
  const f = { ...start, rules: { ...start.rules } }; const s = sheet(tr('Tische filtern', 'Filter tables')); const any = { value: '', label: tr('egal', 'any') };
  const show = btn('', () => { s.close(); done(f); }, 'gold');
  const changed = () => { const n = count(f); show.textContent = n === 1 ? tr('Einen Tisch zeigen', 'Show one table') : tr(`${n} Tische zeigen`, `Show ${n} tables`); };
  const draw = () => {
    const m = games.find((g) => g.id === f.game); const seats = (m ? playerCounts(m) : [2, 3, 4, 5, 6]).filter((n) => n > 1); if (f.seats && !seats.includes(f.seats)) f.seats = 0;
    const rule = (o) => {
      if (o.type === 'number' || o.once) return null;
      const list = o.type === 'toggle' ? [{ value: true, label: tr('an', 'on') }, { value: false, label: tr('aus', 'off') }] : o.choices.map((c) => ({ value: c.value, label: tx(c.label) }));
      const pick = chips([any, ...list], o.id in f.rules ? f.rules[o.id] : '', (v) => { if (v === '') delete f.rules[o.id]; else f.rules[o.id] = v; reveal(); changed(); }, tx(o.label));
      return o.type === 'toggle' ? h('div.rule-row', h('span', tx(o.label)), pick) : field(tx(o.label), pick);
    };
    /** Nach Gruppen geordnet. Was an einer anderen Regel hängt, erscheint erst, wenn nach dieser gesucht wird. */
    const rows = []; const reveal = () => { const values = { ...defaultOptions(m), ...f.rules }; for (const r of rows) { const on = optionOpen(r.o, values); r.el.hidden = !on; if (!on) delete f.rules[r.o.id]; } };
    const rules = () => { let group = null; const out = []; for (const o of m.options) { const el = rule(o); if (!el) continue; const g = o.group ? tx(o.group) : null; if (g && g !== group) out.push(h('h4.group-t', g)); group = g; rows.push({ o, el }); out.push(el); } reveal(); return out; };
    fill(s.body, field(tr('Spiel', 'Game'), gameSelect(games, f.game, (v) => { f.game = v; f.rules = {}; draw(); })),
      field(tr('Plätze am Tisch', 'Seats at the table'), chips([any, ...seats.map((n) => ({ value: n, label: String(n) }))], f.seats || '', (v) => { f.seats = v || 0; changed(); }, tr('Plätze am Tisch', 'Seats at the table'))),
      field(tr('Spielhilfe', 'Game help'), chips([any, ...['frei', 'aktiv', 'aus', 'faul'].map((x) => ({ value: x, label: helpName(x) }))], f.help, (v) => { f.help = v; changed(); }, tr('Spielhilfe', 'Game help'))),
      toggle(tr('Nur mit freiem Platz', 'Only with a free seat'), f.free, (v) => { f.free = v; changed(); }), toggle(tr('Nur ohne Passwort', 'Only without a password'), f.open, (v) => { f.open = v; changed(); }),
      toggle(tr('Nur übliche Regeln', 'Usual rules only'), f.usual, (v) => { f.usual = v; if (v) f.rules = {}; draw(); }),
      !f.usual && h('h3.section-t', tr('Hausregeln', 'House rules')), !f.usual && (m ? (m.options?.length ? rules() : h('p.note', tr('Dieses Spiel hat keine einstellbaren Regeln.', 'This game has no adjustable rules.'))) : h('p.note', tr('Wähl oben ein Spiel, dann kannst du nach seinen Hausregeln filtern.', 'Pick a game above to filter by its house rules.'))));
    changed();
  };
  draw(); s.footer(btn(tr('Zurücksetzen', 'Reset'), () => { Object.assign(f, emptyFilter(f.game)); draw(); }, 'muted'), show);
}
