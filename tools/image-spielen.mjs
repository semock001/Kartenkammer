/* Spielt eine Runde gegen die KI auf einem laufenden Server (für tools/image-pruefen.sh). neu: anmelden und spielen, alt: nach einem Neustart noch bekannt? */
import { readFileSync, writeFileSync } from 'node:fs';
import WebSocket from 'ws';
const [url, file, mode] = process.argv.slice(2); const tokenFile = `/tmp/${file.replace(/\W/g, '_')}`; const ws = new WebSocket(url); let rid = 0; const send = (t, data = {}) => ws.send(JSON.stringify({ t, rid: ++rid, ...data })); let moves = 0;
setTimeout(() => { console.error('FEHLER: keine Partie zustande gekommen'); process.exit(1); }, 90000);
ws.on('error', (e) => { console.error(`FEHLER: ${e.message}`); process.exit(1); });
ws.on('open', () => send('hello', { proto: 1, name: 'Probe Pia', country: 'DE', avatar: 'eule', lang: 'de', ...(mode === 'alt' ? { token: readFileSync(tokenFile, 'utf8') } : {}) }));
ws.on('message', (raw) => {
  const m = JSON.parse(raw); if (m.t === 'error') { if (m.code === 'stale') return; console.error('FEHLER:', JSON.stringify(m)); process.exit(1); }
  if (m.t === 'welcome' && mode === 'alt') { if (m.token !== readFileSync(tokenFile, 'utf8')) { console.error('FEHLER: Spieler nach dem Neustart unbekannt'); process.exit(1); } send('board', { game: 'mau-mau', mode: 'solo', scope: 'world', period: 'all' }); return; }
  if (m.t === 'board') { if (!m.you || m.you.games !== 1) { console.error('FEHLER: Wertung weg', JSON.stringify(m)); process.exit(1); } console.log(`ok  nach dem Neustart noch da: ${m.you.name}, Wertung ${m.you.rating}`); process.exit(0); }
  if (m.t === 'welcome') { writeFileSync(tokenFile, m.token); console.log(`ok  angemeldet, ${m.games.length} Spiele`); const c = m.characters.find((x) => x.level === 4) || m.characters[0]; send('lobby.solo', { game: 'mau-mau', players: 2, options: {}, rounds: 1, bots: [{ character: c.id, level: c.level }] }); send('pace', { value: 0.05 }); }
  if (m.t === 'game' && m.legal.length && m.view.turns.includes(m.seat)) { const a = m.legal.find((x) => !/^(draw|zieh)/.test(x.id)) || m.legal[0]; moves += 1; send('act', { seq: m.seq, action: a.id }); }
  if (m.t === 'match') { console.log(`ok  Partie gegen „Profi“ gespielt, ${moves} Züge`); setTimeout(() => process.exit(0), 500); }
});
