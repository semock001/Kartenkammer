#!/bin/bash
# Prüft ein fertiges Server-Image: startet, spielt, vergisst nichts. Aufruf: tools/image-pruefen.sh <image>
set -euo pipefail
image=$1; name=kk-probe; port=18787; ordner=$(mktemp -d); url=http://127.0.0.1:$port
fehlt() { docker logs --tail 20 $name || true; echo "FEHLER: $1"; exit 1; }
trap 'docker rm -f $name >/dev/null 2>&1 || true; docker run --rm -v "$ordner:/x" --entrypoint sh "$image" -c "rm -rf /x/*" || true' EXIT
start() { docker run -d --name $name -p $port:8787 -v "$ordner:/data" "$@" "$image" >/dev/null; for _ in $(seq 40); do curl -fsS $url/health >/dev/null 2>&1 && return; sleep 0.5; done; docker logs $name; echo "FEHLER: startet nicht"; exit 1; }
sudo chown root:root "$ordner" 2>/dev/null || true          # so legen Proxmox und Docker neue Ordner an
start -e KK_NAME=Probe
echo "ok  startet mit einem Ordner, der Root gehört: $(curl -fsS $url/health)"
wer=$(docker exec $name sh -c 'stat -c %U /proc/1'); [ "$wer" = node ] || { echo "FEHLER: läuft als $wer"; exit 1; }; echo "ok  läuft ohne Root-Rechte ($wer)"
curl -fsS $url/ | grep Kartenkammer >/dev/null && echo "ok  liefert die App" || fehlt "liefert die App"
node tools/image-spielen.mjs ws://127.0.0.1:$port/ws "$ordner/token" neu
docker exec $name cp /data/turniere.beispiel.json /data/turniere.json
docker exec $name node server/turniere.mjs pruefen >/dev/null && echo "ok  Zeitpläne aus der Vorlage" || fehlt "Zeitpläne aus der Vorlage"
docker stop -t 10 $name >/dev/null; [ "$(docker inspect -f '{{.State.ExitCode}}' $name)" = 0 ] || { docker logs --tail 20 $name; echo "FEHLER: fährt nicht sauber herunter"; exit 1; }; echo "ok  fährt sauber herunter"
docker rm $name >/dev/null; start
node tools/image-spielen.mjs ws://127.0.0.1:$port/ws "$ordner/token" alt
[ "$(curl -fsS $url/api/turniere | node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>console.log(JSON.parse(s).list.length>0))')" = true ] && echo "ok  Turniere sind ausgeschrieben" || fehlt "Turniere sind ausgeschrieben"
zert=$(mktemp -d); openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 90 -subj /CN=karten.example -addext subjectAltName=DNS:karten.example -keyout "$zert/privkey.pem" -out "$zert/fullchain.pem" 2>/dev/null
ca=$(mktemp); cp "$zert/fullchain.pem" "$ca"
sudo chown -R root:root "$zert"; sudo chmod 600 "$zert/privkey.pem"          # so liegt der Schlüssel bei certbot
docker rm -f $name >/dev/null; start -v "$zert:/tls:ro" -e KK_CERT=/tls/fullchain.pem -e KK_KEY=/tls/privkey.pem
curl -fsS --cacert "$ca" --resolve karten.example:$port:127.0.0.1 https://karten.example:$port/health | grep '"https":true' >/dev/null && echo "ok  HTTPS auf demselben Port, obwohl nur Root den Schlüssel lesen darf" || fehlt "HTTPS auf demselben Port, obwohl nur Root den Schlüssel lesen darf"
[ "$(curl -s -o /dev/null -w '%{http_code}' $url/)" = 308 ] && echo "ok  unverschlüsselte Aufrufe werden umgeleitet" || fehlt "unverschlüsselte Aufrufe werden umgeleitet"
docker inspect -f '{{.State.Health.Status}}' $name | grep -E 'starting|healthy' >/dev/null && echo "ok  Lebenszeichen" || fehlt "Lebenszeichen"
docker rm -f $name >/dev/null; start --user 1000:1000 && echo "ok  startet auch gleich als gewöhnlicher Benutzer" || fehlt "startet auch gleich als gewöhnlicher Benutzer"
docker rm -f $name >/dev/null; start --workdir / && echo "ok  startet auch ohne Arbeitsverzeichnis (Proxmox)" || fehlt "startet auch ohne Arbeitsverzeichnis (Proxmox)"
docker exec $name node /srv/kartenkammer/server/verwalten.mjs sichern /data/probe.db >/dev/null; [ "$(docker exec $name stat -c %U /data/probe.db)" = node ] && echo "ok  Werkzeuge schreiben mit den Rechten des Servers" || fehlt "Werkzeuge schreiben mit den Rechten des Servers"
docker logs $name | tail -n 4
