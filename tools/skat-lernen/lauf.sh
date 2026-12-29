#!/bin/bash
# Übt auf GitHub: lauf.sh lernen <name> <h1> <h2> <minuten> <rate0> <rate1> [startnetz]  ·  lauf.sh arena <h1> <h2> <partien> <A> <B>
set -euo pipefail
cd "$(dirname "$0")"; lscpu | grep "Model name"; nproc
netze() { git -C ../.. fetch -q origin labor/skat-netze 2>/dev/null && git -C ../.. worktree add -q -f /tmp/netze origin/labor/skat-netze 2>/dev/null || true; [ -d /tmp/netze ] || { git -C ../.. worktree add -q --detach /tmp/netze; (cd /tmp/netze && git checkout -q --orphan leer && git rm -rfq .); }; }
baue() { for p in "$@"; do g++ -Ofast -march=native -std=c++17 -fopenmp-simd -pthread -DH1=$H1 -DH2=$H2 $p.cpp -o $p; done; }
liefere() { cd /tmp/netze; git config user.name Claude; git config user.email noreply@anthropic.com; git add -A; git commit -qm "$1"; for i in $(seq 8); do git push -q origin HEAD:refs/heads/labor/skat-netze && return; sleep $((RANDOM % 20 + 3)); git fetch -q origin labor/skat-netze; git rebase -q FETCH_HEAD || { git rebase --abort; git reset -q --soft FETCH_HEAD; git commit -qm "$1"; }; done; echo "nicht abgeliefert"; exit 1; }
what=$1; shift
case $what in
lernen) name=$1; H1=$2; H2=$3; min=$4; r0=$5; r1=$6; start=${7:-}; baue pool lern arena glaub; netze; [ -z "$start" ] || cp /tmp/netze/$start $name.net; time ./pool pool.bin 5000000 $(nproc) $((RANDOM + 1)) 0.12; ./lern pool.bin $name.net $min $(nproc) $r0 $r1; ./arena pool.bin 1500 $(nproc) netz:$name.net offen:40:150; cp $name.net /tmp/netze/; liefere "$name";;
# runde <name> <h1> <h2> <minuten> <startnetz> <durchgaenge> <rate0> <rate1> <rest des spielers>
etikett) shift; H1=$2; H2=$3; min=$4; start=$5; baue pool etikett; netze; cp /tmp/netze/* .; cp $start start.net; ./pool pool.bin 600000 $(nproc) $((RANDOM * 7 + 1)) 0.12; ./etikett pool.bin lagen.lab $min $(nproc) tief:start.net:$9;;
# lagen <lauf> runde <name> …: noch einmal aus den Lagen eines früheren Laufs lernen
lagen) id=$1; shift; mkdir -p /tmp/lagen; gh run download $id -R semock001/Kartenkammer -D /tmp/lagen; exec bash lauf.sh schule "$@";;
schule) shift; name=$1; H1=$2; H2=$3; start=$5; baue pool schule arena; netze; cp /tmp/netze/* .; cp $start start.net; ./schule start.net $name.net $6 $(nproc) $7 $8 /tmp/lagen/*/lagen.lab; cp $name.net /tmp/netze/; (liefere "$name"); ./pool pool.bin 200000 $(nproc) 99; ./arena pool.bin 20000 $(nproc) netz:$name.net netz:start.net; ./arena pool.bin 1500 $(nproc) netz:$name.net offen:60:150; ./arena pool.bin 2000 $(nproc) tief:$name.net:$9 tief:start.net:$9;;
# eich <h1> <h2> <partien> <wertnetz> <spieler>
# reizen <A> <B> <paare> <ms> <ab> [optionen]: nur Reizen und Drücken
reizen) cd ../..; git fetch -q origin spiel/skat spiel/skat-192 spiel/skat-384 main; git worktree add -q /tmp/ui origin/spiel/skat; bau() { git show origin/${1%%@*}:packs/games/skat/ai.js > /tmp/$2.mjs; echo "/tmp/$2.mjs@${1#*@}"; }; export UI=/tmp/ui KERNE=$(nproc); cp tools/skat-lernen/js/reizen.mjs /tmp/reizen.mjs; node /tmp/reizen.mjs "$(bau $1 a)" "$(bau $2 b)" $3 $4 $5 ${6:-};;
# runden: wie reizen, aber jeder spielt auch seine Karten selbst
runden) VOLL=1 exec bash lauf.sh reizen "$@";;
eich) H1=$1; H2=$2; baue pool eich; netze; cp /tmp/netze/* .; ./pool pool.bin 300000 $(nproc) $RANDOM 0.12; ./eich pool.bin $4 $3 $(nproc) $5;;
# js <A> <B> <spiele> <ms> <ab>: Vergleich im echten Spielcode. A, B: zweig@stufe[@tune]
js) g++ -O3 -std=c++17 -pthread pool.cpp -o pool; g++ -O2 -std=c++17 spiele.cpp -o spiele; ./pool pool.bin 60000 $(nproc) 4242; mkdir -p /home/claude/skatlab 2>/dev/null || sudo mkdir -p /home/claude/skatlab && sudo chmod -R 777 /home/claude; ./spiele pool.bin 50000 > /home/claude/skatlab/spiele.txt; cd ../..; git fetch -q origin spiel/skat spiel/skat-192 spiel/skat-384 main; git worktree add -q /tmp/ui origin/spiel/skat; bau() { git show origin/${1%%@*}:packs/games/skat/ai.js > /tmp/$2.mjs; echo "/tmp/$2.mjs@${1#*@}"; }; export UI=/tmp/ui KERNE=$(nproc); cp tools/skat-lernen/js/arena.mjs /tmp/arena.mjs; node /tmp/arena.mjs "$(bau $1 a)" "$(bau $2 b)" $3 $4 $5;;
arena) H1=$1; H2=$2; n=$3; baue pool arena; netze; cp /tmp/netze/* . 2>/dev/null || true; ./pool pool.bin 200000 $(nproc) 99; ./arena pool.bin $n $(nproc) "$4" "$5";;
esac
