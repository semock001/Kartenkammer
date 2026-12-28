#!/bin/sh
# Startet den Server im Container. Der Datenordner gehört nach dem Anlegen oft Root (Proxmox, eingehängte Ordner).
# Deshalb beginnt der Container als Root, übergibt den Ordner und läuft dann ohne Root-Rechte weiter.
set -e
cd "$(dirname "$0")/.."      # nicht jeder Starter beachtet das Arbeitsverzeichnis des Images
daten="${KK_DATA:-/data}"
mkdir -p "$daten"
if [ "$(id -u)" = 0 ]; then
  [ "$(stat -c %u "$daten")" = "$(id -u node)" ] || chown -R node:node "$daten"
  exec su-exec node "$0" "$@"
fi
# Vorlage für Turniere: umbenennen in turniere.json, dann gelten die Termine
cp server/turniere.beispiel.json "$daten/turniere.beispiel.json" 2>/dev/null || true
exec "$@"
