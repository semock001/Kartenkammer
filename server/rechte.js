/* Werkzeuge, die jemand als Root im Container aufruft (docker exec, pct exec), schrieben Dateien, die der Server danach nicht mehr anfassen darf. */
import { statSync } from 'node:fs';

/** Als Root gestartet: weiter mit den Rechten dessen, dem der Datenordner gehört. */
export function actAsOwner(dir) {
  if (process.getuid?.() !== 0) return;
  try {
    const { uid, gid } = statSync(dir);
    if (uid) { process.setgroups([gid]); process.setgid(gid); process.setuid(uid); }
  } catch { /* Ordner fehlt: das meldet das Werkzeug selbst */ }
}
