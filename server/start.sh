#!/bin/sh
# Startet den Server im Container. Der Datenordner gehört nach dem Anlegen oft Root (Proxmox, eingehängte Ordner).
# Deshalb beginnt der Container als Root, übergibt den Ordner und läuft dann ohne Root-Rechte weiter.
set -e
cd "$(dirname "$0")/.."      # nicht jeder Starter beachtet das Arbeitsverzeichnis des Images
daten="${KK_DATA:-/data}"
mkdir -p "$daten"
if [ "$(id -u)" = 0 ]; then
  [ "$(stat -c %u "$daten")" = "$(id -u node)" ] || chown -R node:node "$daten"
  # Schlüssel sind meist nur für Root lesbar. Root legt dem Server eine Kopie hin und hält sie aktuell, auch nach einer Erneuerung.
  von_cert="${KK_CERT:-$daten/tls/fullchain.pem}"; von_key="${KK_KEY:-$daten/tls/privkey.pem}"
  export KK_CERT=/run/kartenkammer/fullchain.pem KK_KEY=/run/kartenkammer/privkey.pem
  mkdir -p /run/kartenkammer && chown node:node /run/kartenkammer && chmod 700 /run/kartenkammer
  holen() {
    [ -f "$von_cert" ] && [ -f "$von_key" ] || return 0
    cmp -s "$von_cert" "$KK_CERT" && cmp -s "$von_key" "$KK_KEY" && return 0
    install -o node -g node -m 400 "$von_key" "$KK_KEY" && install -o node -g node -m 400 "$von_cert" "$KK_CERT"
  }
  holen || echo "Achtung: Das Zertifikat ließ sich nicht kopieren."
  (while sleep 60; do holen || true; done) &
  exec su-exec node "$0" "$@"
fi
# Vorlage für Turniere: umbenennen in turniere.json, dann gelten die Termine
cp server/turniere.beispiel.json "$daten/turniere.beispiel.json" 2>/dev/null || true
exec "$@"
