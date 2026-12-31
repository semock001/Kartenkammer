/*
 * Schnittstelle zum Online-Dienst. Die Oberfläche kennt nur diese Klasse.
 * Für einen anderen Dienst (z. B. Firebase) eine Klasse mit denselben Methoden
 * und Ereignissen schreiben und unten in createBackend() eintragen.
 *
 * Ereignisse: status, lobbies, lobby, lobbyLeft, game, match, chat, error
 *   Turniere     tournaments, tournament, tournamentCall (dein Tisch steht bereit), tournamentNote
 *   Tischrunden  circles, circle, circleLeft
 *
 * Turniere (Rückgabe jeweils als Promise, Fehler tragen code und text):
 *   tournaments({ game?, past? })                  → { list: [Info] }
 *   watchTournaments(game?) / unwatchTournaments()   Ereignis tournaments { list }
 *   tournament(id)                                 → { tournament }
 *   watchTournament(id) / unwatchTournament()      → { tournament }, danach Ereignis tournament { tournament }
 *   joinTournament(id), leaveTournament(id), checkinTournament(id) → { tournament }
 *   joinLobby({ id: lobbyId })                       zum zugelosten Tisch
 *   myTournaments                                    [Info] der eigenen, die noch kommen oder laufen
 * Tischrunden:
 *   circles({ game?, mine? })                      → { list: [CInfo] }
 *   circle(id, { before? })                        → { circle }
 *   watchCircle(id) / unwatchCircle()              → { circle }, danach Ereignis circle { circle }
 *   createCircle({ name, game, players, options, rounds, help, results, entry }) → { circle }
 *   joinCircle({ id } | { code }), configCircle(id, { name?, results?, entry?, newCode? }),
 *   removeFromCircle(id, nr), closeCircle(id)      → { circle }
 *   leaveCircle(id), deleteCircle(id)              → { id, reason }
 *   circleTable(id)                                → { lobby }
 * Chat für alle und Flüstern (app/saal.js): hall sagt, ob der Server das kann. Ereignisse saal, saalMsg, saalWhisper, saalLeute,
 *   Anfragen über request('saal.say' | 'saal.whisper' | 'saal.block', …), Wiederbeitritt über wishes.
 * Felder: docs/PROTOKOLL.md
 */
import { SelfhostBackend } from './selfhost.js';
import { webAddress } from './adresse.js';
import { config } from '../config.js';
import { settings } from '../store.js';

/** Adresse des Servers oder '' (kein Online-Spiel). Ein eigener Server aus den Einstellungen geht vor. */
export const resolveServer = async () => settings.server || standardServer();

/** Der Server, den die App ohne eigene Angabe benutzt. */
export async function standardServer() {
  if (config.server !== 'auto') return config.server || '';
  if (config.home?.at.includes(location.hostname)) return config.home.server;
  if (!/^https?:$/.test(location.protocol) || location.hostname.endsWith('.github.io')) return '';   // GitHub Pages hat keinen Server
  try {
    const r = await fetch(new URL('health', document.baseURI), { cache: 'no-store' });
    if (!r.ok || !(await r.json()).ok) return '';
    const u = new URL('ws', document.baseURI); u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    return u.href;
  } catch { return ''; }
}

/**
 * Adresse für Einladungen. Wer sie öffnet, muss auf demselben Server landen. Zwei Fälle führen deshalb zur App auf dem Spielserver:
 * Mit eigenem Server würde diese Seite den Gast zum Standardserver schicken, und die Android-App läuft unter einer Adresse, die es nur in ihr gibt.
 */
export function shareBase(online) {
  const server = settings.server || (location.hostname === 'appassets.androidplatform.net' && (online?.url || config.home?.server)) || '';
  return /^wss?:/.test(server) ? webAddress(server) : location.origin + location.pathname;
}

export const createBackend = () => new SelfhostBackend(resolveServer);
