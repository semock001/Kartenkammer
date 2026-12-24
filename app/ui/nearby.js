/* Am selben Ort: Tische in der Nähe finden oder selbst einen anbieten. Nur in der Android-App. */
import { h, fill } from '../dom.js';
import { tr, tx } from '../i18n.js';
import { settings, read } from '../store.js';
import { playerCounts } from '../../core/runtime.js';
import * as packs from '../packs.js';
import { bridge, gameMark } from '../nearby/bridge.js';
import { btn, sheet, toast, errorText } from './common.js';

const LOST = 9000;   // so lange bleibt ein Tisch in der Liste, wenn sein Funkschild verstummt

const oldAndroid = () => (bridge.info?.sdk || 99) < 31;
const whyText = (why) => ({
  denied: oldAndroid() ? tr('Android 10 und 11 verlangen für die Suche über Bluetooth die Standortfreigabe. Deinen Standort nutzt die App nicht. Du kannst sie in den Android-Einstellungen dieser App erteilen.', 'Android 10 and 11 require the location permission to search over Bluetooth. The app does not use your location. You can allow it in the Android settings of this app.')
    : tr('Ohne die Erlaubnis „Geräte in der Nähe“ sehen sich die Handys nicht. Du kannst sie in den Android-Einstellungen dieser App erteilen.', 'Without the “Nearby devices” permission the phones cannot see each other. You can allow it in the Android settings of this app.'),
  off: tr('Bluetooth ist aus. Schalte es ein und versuch es noch einmal.', 'Bluetooth is off. Turn it on and try again.'),
  location: tr('Schalte den Standort des Handys ein. Android 10 und 11 verlangen das für die Suche über Bluetooth. Deinen Standort nutzt die App nicht.', 'Turn on location on your phone. Android 10 and 11 require it to search over Bluetooth. The app does not use your location.'),
  old: tr('Dafür braucht dein Handy Android 10 oder neuer.', 'This needs Android 10 or newer.'),
  none: tr('Dieses Gerät hat kein passendes Bluetooth.', 'This device has no suitable Bluetooth.'),
}[why] || tr('Bluetooth antwortet gerade nicht. Schalte es kurz aus und wieder ein und versuch es noch einmal.', 'Bluetooth is not responding right now. Turn it off and on again, then try once more.'));

export const hostLeaves = () => tr('Der Tisch läuft auf deinem Handy. Schließt du ihn, ist die Runde für alle zu Ende.', 'The table runs on your phone. If you close it, the game ends for everyone.');

/** Hinweis im Warteraum: Kann man den Tisch sehen? */
export function nearbySign(b) {
  const bad = b.host && b.offered && !b.offered.ok;
  return h('div.panel', { style: { padding: '14px 16px' } }, h('div.stack-v', { style: { gap: '10px' } },
    b.host ? h('p', bad ? tr('Die anderen sehen deinen Tisch noch nicht.', 'The others cannot see your table yet.') : tr('Dein Tisch ist offen. Die anderen tippen in ihrer App auf „Am selben Ort“ und dann auf „Beitreten“.', 'Your table is open. The others tap “Same room” in their app and then “Join”.'))
      : h('p', tr('Du bist über Bluetooth verbunden. Bleibt in der Nähe voneinander.', 'You are connected over Bluetooth. Stay close to each other.')),
    bad && h('p.note', whyText(b.offered.why)), bad && h('div.row', btn(tr('Noch einmal versuchen', 'Try again'), () => b.offerAgain(), 'gold small'), b.offered.why === 'denied' && btn(tr('App-Einstellungen', 'App settings'), () => bridge.tell('settings'), 'small'))));
}

async function askName() {
  if (settings.name) return true;
  const { profileForm } = await import('./settings.js');
  return new Promise((resolve) => {
    let answer = false; const s = sheet(tr('Wie heißt du am Tisch?', 'What is your name at the table?'), { onclose: () => resolve(answer) });
    s.body.append(profileForm({ country: false }), h('p.note', tr('Deinen Namen und Avatar sehen nur die Handys am Tisch. Ins Internet geht davon nichts.', 'Only the phones at the table see your name and avatar. Nothing goes to the internet.')));
    s.footer(btn(tr('Weiter', 'Continue'), () => { if (settings.name.trim().length < 2) { toast(tr('Bitte gib einen Namen mit mindestens zwei Zeichen ein.', 'Please enter a name with at least two characters.'), true); return; } answer = true; s.close(); }, 'gold big'));
  });
}

export async function openNearby(app, gameId) {
  await bridge.ready;
  if (bridge.bluetooth !== 'ok') { const s = sheet(tr('Am selben Ort', 'Same room')); s.body.append(h('p', whyText(bridge.bluetooth))); s.footer(btn(tr('Verstanden', 'Got it'), () => s.close(), 'gold')); return; }
  if (!await askName()) return;
  const [{ openCreate }, { HostTable, GuestTable }] = await Promise.all([import('./online.js'), import('../nearby/table.js')]);
  const games = packs.all('game').filter((p) => !p.imported); const seen = new Map(); let problem = null; let joining = null; let closed = false;
  const s = sheet(tr('Am selben Ort', 'Same room'), { wide: true, onclose: () => { closed = true; clearInterval(timer); off.forEach((f) => f()); bridge.search(false); } });
  const box = h('div.stack-v'); let drawn = '';

  const last = read('last', ''); const usual = [gameId, last, 'skat'].find((id) => games.some((p) => p.id === id && playerCounts(p.manifest).some((n) => n > 1)));
  const offer = () => openCreate(app, usual, async (p) => {
    try { const table = await p; s.close(); app.sitNearby(table); app.enterLobby(); } catch (e) { toast(errorText(e), true); }
  }, {}, { nearby: true, make: async (data) => {
    const table = new HostTable(data.game);
    try { await table.connect(); await table.allow(); await table.createLobby({ ...data, listed: true, password: undefined }); return table; } catch (e) { table.dispose(); throw e; }
  } });

  const join = async (t) => {
    joining = t.table; draw(); bridge.search(false); const table = new GuestTable(t.table, t.id);
    try {
      await table.connect(); const mine = packs.game(table.games[0]?.id);
      if (!mine || mine.manifest.version !== table.games[0].version) throw Object.assign(new Error('version'), { text: { de: 'Ihr habt verschiedene Fassungen der App. Bringt beide Handys auf denselben Stand.', en: 'You have different versions of the app. Bring both phones to the same version.' } });
      const { list } = await table.request('lobbies.watch'); if (!list.length) throw new Error('gone'); await table.joinLobby({ id: list[0].id });
      if (closed) { table.leaveLobby(); table.dispose(); return; }
      s.close(); app.sitNearby(table); app.enterLobby();
    } catch (e) {
      table.dispose(); joining = null; if (closed) return;
      toast(e.text ? errorText(e) : tr('Die Verbindung hat nicht geklappt. Geht näher zusammen und versucht es noch einmal.', 'The connection did not work. Move closer together and try again.'), true); search();
    }
  };

  const row = (t) => {
    const pack = games.find((p) => gameMark(p.id) === t.game); const full = t.taken >= t.seats; const here = joining === t.table;
    return h('div.lobby-row', h('b', t.name || tr('Tisch', 'Table')), h('small', [pack ? tx(pack.manifest.name) : tr('unbekanntes Spiel', 'unknown game'), full ? tr('voll oder schon im Spiel', 'full or already playing') : tr(`${t.taken} von ${t.seats} Plätzen besetzt`, `${t.taken} of ${t.seats} seats taken`)].join(', ')),
      btn(here ? tr('Verbinde …', 'Connecting …') : tr('Beitreten', 'Join'), () => join(t), 'green small', { disabled: full || !pack || t.v !== 1 || !!joining }));
  };
  const draw = () => {
    const list = [...seen.values()]; const key = JSON.stringify([problem, joining, list.map((t) => [t.table, t.name, t.game, t.taken, t.seats])]); if (key === drawn) return; drawn = key;
    fill(box, problem ? h('div.empty', h('p', whyText(problem)), h('div.row', { style: { justifyContent: 'center', flexWrap: 'wrap' } }, problem === 'denied' && btn(tr('App-Einstellungen', 'App settings'), () => bridge.tell('settings'), 'muted'), btn(tr('Noch einmal versuchen', 'Try again'), search, 'gold')))
      : list.length ? list.map(row) : h('div.empty', h('p', tr('Ich suche nach Tischen in der Nähe …', 'Looking for tables nearby …')), h('p.note', tr('Auf einem anderen Handy muss jemand die Kartenkammer-App öffnen und auf „Tisch anbieten“ tippen.', 'Someone has to open the Kartenkammer app on another phone and tap “Offer a table”.'))));
  };
  const search = async () => {
    problem = null; draw(); const r = await bridge.allow('search'); if (closed) return;
    if (r.ok) bridge.search(true); else { problem = r.why; draw(); }
  };
  const off = [
    bridge.on('table', (m) => { seen.set(m.table, { ...m, name: m.name || seen.get(m.table)?.name, at: Date.now() }); draw(); }),
    bridge.on('searching', (m) => { if (!m.ok) { problem = m.why; draw(); } }),
  ];
  const timer = setInterval(() => { if (joining) return; for (const [k, t] of seen) if (Date.now() - t.at > LOST) seen.delete(k); draw(); }, 1000);
  s.body.append(h('p.note', tr('Zusammen spielen über Bluetooth, ganz ohne Internet. Ein Handy bietet den Tisch an, die anderen setzen sich dazu.', 'Play together over Bluetooth, without any internet. One phone offers the table, the others sit down.')), box);
  s.footer(btn(tr('Tisch anbieten', 'Offer a table'), offer, 'gold big')); draw(); search();
}
