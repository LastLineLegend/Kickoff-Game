#!/bin/bash
# Arena helper's close views of the goals and the shell above the wall:
#   bash scripts/arenashots.sh <tag> [only]   writes shots/vq3/arena/<tag>/*.png (GAME_URL=http://127.0.0.1:5581/ for "before")
# `only` takes a pattern of view names (e.g. "g15|gin") to retake just those.
tag=${1:-now}
only=${2:-.}
d=shots/vq3/arena/$tag
mkdir -p $d
Q=${VQ_QUERY:-"&noui&nobot"}
v() { n=$1; shift; echo "$n" | grep -Eq "$only" || return 0; node scripts/view.mjs --width 1600 --height 900 --query "$Q" --steps 4 --out $d/$n.png "$@"; }
P() { echo "const g=window.__game; g.world.ball.pos={x:$4/50,y:$5/50,z:${6:-93}/50}; g.world.ball.vel={x:0,y:0,z:0}; g.world.ball.angVel={x:0,y:0,z:0}; g.player.place($1,$2,17,$3);"; }
OUT="$(P 0 -3000 1.5708 0 -2000)"
v g15 --eval "$OUT" --pos "-200,3500,260" --at "0,5000,330" --fov 75
v g40 --eval "$OUT" --pos "-600,1000,450" --at "0,5000,420" --fov 60
v gin --eval "$OUT" --pos "0,4700,180" --at "200,5880,330" --fov 90
v gmouth --eval "$OUT" --pos "-650,5780,170" --at "300,4600,420" --fov 95
v gbehind --eval "$OUT" --pos "700,6250,520" --at "0,5000,330" --fov 80
v wall --eval "$OUT" --pos "3650,-1400,700" --at "4000,600,520" --fov 85
v wallcar --eval "$OUT" --pos "3700,-1300,360" --at "4000,800,620" --fov 95
v ballgoal --eval "$(P 0 -3000 1.5708 300 5020 200)" --pos "-500,3900,330" --at "200,5000,250" --fov 70
v ballgoal2 --eval "$(P 0 -3000 1.5708 -400 5060 400)" --pos "1500,4300,250" --at "-300,5100,350" --fov 70
v endwall --eval "$OUT" --pos "0,-1500,900" --at "0,5000,800" --fov 60
v shim1 --eval "$OUT" --pos "1000,-2500,500" --at "4000,500,600" --fov 70
v shim2 --eval "$OUT" --pos "1000,-2497,500" --at "4000,503,600" --fov 70
