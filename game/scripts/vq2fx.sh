#!/usr/bin/env bash
# Second visual pass, effects: the goal explosion from the playing camera (as in reference still 11) and from
# further off, and the boost from the reference stills' chase cameras.
# Usage: bash scripts/vq2fx.sh before|after [name ...]   -> shots/fx/v2<b|a>_<name>_<step>.png
cd "$(dirname "$0")/.."
WHICH="$1"; shift
if [ "$WHICH" = "before" ]; then export GAME_URL="http://127.0.0.1:5581/"; P="v2b"; else unset GAME_URL; P="v2a"; fi
ONLY=("$@")
want() { [ ${#ONLY[@]} -eq 0 ] && return 0; for n in "${ONLY[@]}"; do [ "$n" = "$1" ] && return 0; done; return 1; }
shot() { local n="$1"; shift; want "$n" || return 0; echo "== $n"; node scripts/fxshot.mjs --name "${P}_$n" --width 1600 --height 900 "$@" | tail -2 | cut -c1-160; }
# a match, past the countdown; the player parked in front of the orange goal, the ball sent in (the goal falls at about step 16)
GOAL="const g=window.__game; for(let i=0;i<700;i+=2) g.stepFrames(2); g.player.place(150,3950,17,Math.PI/2); g.world.ball.pos={x:6,y:96,z:5}; g.world.ball.vel={x:0,y:40,z:0};"
MQ="&noui&nobot&mode=match${VQ_QUERY}"
shot goalchase --query "$MQ" --at 24,36,56,90,136,150,260 --eval "$GOAL"
shot goalwide --query "$MQ" --at 56,150 --eval "$GOAL" --fixed "14,3.5,26,2,4,50" --fov 60
shot goalfar --query "$MQ" --at 56 --eval "$GOAL" --fixed "20,6,-40,0,6,50" --fov 50
GOALB="const g=window.__game; for(let i=0;i<700;i+=2) g.stepFrames(2); g.world.cars[1].place(150,-3950,17,-Math.PI/2); g.world.ball.pos={x:6,y:-96,z:5}; g.world.ball.vel={x:0,y:-40,z:0};"
shot goalorange --query "$MQ" --at 56 --eval "$GOALB" --fixed "14,3.5,-26,2,4,-50" --fov 60
# boost from the reference stills' chase cameras (01 by the side wall, 04 facing the side wall)
FQ="&noui&nobot${VQ_QUERY}"
AWAY="window.__game.world.ball.pos={x:70,y:60,z:1.87};"
shot boost01 --query "$FQ" --at 30,90 --eval "const g=window.__game; g.player.place(2600,-3000,17,Math.PI/2);$AWAY" --script "{throttle:1,boost:true,ballCam:false}"
shot boost04 --query "$FQ" --at 30,90 --eval "const g=window.__game; g.player.place(-1500,0,17,0);$AWAY" --script "{throttle:1,boost:true,ballCam:false}"
shot orange01 --query "$FQ" --at 90 --eval "const g=window.__game; g.player.team=1; g.player.place(2600,-3000,17,Math.PI/2);$AWAY" --script "{throttle:1,boost:true,ballCam:false}"
# under the grade: orange in the roof's shade, blue in the roof's shade (the shade lies along the +x side)
shot boostshade --query "$FQ" --at 90 --eval "const g=window.__game; g.player.place(3300,-4000,17,Math.PI/2);$AWAY" --script "{throttle:1,boost:true,ballCam:false}"
shot orangeshade --query "$FQ" --at 90 --eval "const g=window.__game; g.player.team=1; g.player.place(3300,-4000,17,Math.PI/2);$AWAY" --script "{throttle:1,boost:true,ballCam:false}"
