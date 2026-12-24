#!/usr/bin/env bash
# Third visual pass, boost: the same scripted runs from the "before" copy (port 5581) and the live one (5580).
# Usage: bash scripts/vq3boost.sh before|after [name ...]   -> shots/fx/b3<b|a>_<name>_<step>.png
cd "$(dirname "$0")/.."
WHICH="$1"; shift
if [ "$WHICH" = "before" ]; then export GAME_URL="http://127.0.0.1:5581/"; P="b3b"; else unset GAME_URL; P="b3a"; fi
ONLY=("$@")
want() { [ ${#ONLY[@]} -eq 0 ] && return 0; for n in "${ONLY[@]}"; do [ "$n" = "$1" ] && return 0; done; return 1; }
shot() { local n="$1"; shift; want "$n" || return 0; echo "== $n"; node scripts/fxshot.mjs --name "${P}_$n" --width 1280 --height 720 "$@" | tail -2 | cut -c1-200; }
FQ="&noui&nobot&noaudio${VQ_QUERY}"
AWAY="g.world.ball.pos={x:70,y:80,z:1.87}; g.player.unlimitedBoost=true;"
BOOST="{throttle:1,boost:true,ballCam:false}"
# down the middle from rest: ignition, sustained, then supersonic
shot chase --query "$FQ" --at 6,20,60,120,300 --eval "const g=window.__game; g.player.place(0,-4600,17,Math.PI/2);$AWAY" --script "$BOOST"
shot chaseo --query "$FQ" --at 60,300 --eval "const g=window.__game; g.player.team=1; g.player.place(0,-4600,17,Math.PI/2);$AWAY" --script "$BOOST"
# supersonic from straight behind (the chase camera above swings out to the side on this run)
shot super --query "$FQ" --at 300 --eval "const g=window.__game; g.player.place(0,-4600,17,Math.PI/2);$AWAY" --script "$BOOST" --side "0,1.3,-4.2" --fov 80
shot supero --query "$FQ" --at 300 --eval "const g=window.__game; g.player.team=1; g.player.place(0,-4600,17,Math.PI/2);$AWAY" --script "$BOOST" --side "0,1.3,-4.2" --fov 80
# a long left turn under boost
shot turn --query "$FQ" --at 100 --eval "const g=window.__game; g.player.place(-1500,-3500,17,Math.PI/2);$AWAY" --script "{throttle:1,boost:true,steer:-0.55,ballCam:false}"
# at rest: the lit ports only
shot rest --query "$FQ" --at 30 --eval "const g=window.__game; g.player.place(0,-3000,17,Math.PI/2);$AWAY" --script "{ballCam:false}"
# a tap: one short burst, then the end of a longer one
shot tap --query "$FQ" --at 4,12,30 --eval "const g=window.__game; g.player.place(0,-3000,17,Math.PI/2);$AWAY" --script "t<6?$BOOST:{throttle:1,ballCam:false}"
shot end --query "$FQ" --at 96,110 --eval "const g=window.__game; g.player.place(0,-4000,17,Math.PI/2);$AWAY" --script "t<90?$BOOST:{throttle:1,ballCam:false}"
# close rear and side, cameras that follow the car
shot rear --query "$FQ" --at 60 --eval "const g=window.__game; g.player.place(0,-4000,17,Math.PI/2);$AWAY" --script "$BOOST" --side "0.7,0.6,-2.6" --fov 60
shot side --query "$FQ" --at 60 --eval "const g=window.__game; g.player.place(0,-4000,17,Math.PI/2);$AWAY" --script "$BOOST" --side "3.2,0.5,0.4" --fov 60
shot sideo --query "$FQ" --at 300 --eval "const g=window.__game; g.player.team=1; g.player.place(0,-4600,17,Math.PI/2);$AWAY" --script "$BOOST" --side "3.4,0.5,0.6" --fov 60
# in the air, nose up a little
shot air --query "$FQ" --at 50 --eval "const g=window.__game; g.player.place(0,-3000,600,Math.PI/2);$AWAY" --script "{throttle:1,boost:true,pitch:0.3,ballCam:false}"
# up the side wall
shot wall --query "$FQ" --at 150,200,250 --eval "const g=window.__game; g.player.place(1500,-1000,17,0.35);$AWAY" --script "$BOOST"
# in the roof's shade, both teams
shot shade --query "$FQ" --at 90 --eval "const g=window.__game; g.player.place(3300,-4000,17,Math.PI/2);$AWAY" --script "$BOOST"
shot shadeo --query "$FQ" --at 90 --eval "const g=window.__game; g.player.team=1; g.player.place(3300,-4000,17,Math.PI/2);$AWAY" --script "$BOOST"
