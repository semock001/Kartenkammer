/*
 * Schnittstelle zum Online-Dienst. Die Oberfläche kennt nur diese Klasse.
 * Für einen anderen Dienst (z. B. Firebase) eine Klasse mit denselben Methoden
 * und Ereignissen schreiben und unten in createBackend() eintragen.
 *
 * Ereignisse: status, lobbies, lobby, lobbyLeft, game, match, chat, error
 */
import { SelfhostBackend } from './selfhost.js';
import { config } from '../config.js';
import { settings } from '../store.js';

/** Adresse des Servers oder '' (kein Online-Spiel). */
export async function resolveServer() {
  const wish = settings.server || config.server;
  if (!wish) return '';
  if (wish !== 'auto') return wish;
  if (!/^https?:$/.test(location.protocol) || location.hostname.endsWith('.github.io')) return '';   // GitHub Pages hat keinen Server
  try {
    const r = await fetch(new URL('health', document.baseURI), { cache: 'no-store' });
    if (!r.ok || !(await r.json()).ok) return '';
    const u = new URL('ws', document.baseURI); u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    return u.href;
  } catch { return ''; }
}

export const createBackend = () => new SelfhostBackend(resolveServer);
