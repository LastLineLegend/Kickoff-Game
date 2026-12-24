#!/usr/bin/env bash
# Visual quality pass, effects: the same set of stills from the "before" copy (port 5581) and the live game (5580).
# Usage: bash scripts/vqfx.sh before|after [name ...]      (no names = every scenario)
# Stills land in shots/fx/vq<b|a>_<name>_<step>.png; scripts/vqfxsheet.sh pairs them up.
cd "$(dirname "$0")/.."
WHICH="$1"; shift
if [ "$WHICH" = "before" ]; then export GAME_URL="http://127.0.0.1:5581/"; P="vqb"; else unset GAME_URL; P="vqa"; fi
Q="&noui&nobot${VQ_QUERY}"
ADD="const g=window.__game; const c=g.world.addCar(1); g.visuals.push(g.makeVisual(c));"
AWAY="window.__game.world.ball.pos={x:70,y:60,z:1.87};"
GOAL0="const g=window.__game; g.world.ball.pos={x:6,y:96,z:5}; g.world.ball.vel={x:0,y:40,z:0};"
GOAL1="const g=window.__game; g.world.ball.pos={x:6,y:-96,z:5}; g.world.ball.vel={x:0,y:-40,z:0};"
JUMP="t<240?{throttle:1}:t<246?{throttle:1,jump:true}:t<286?{throttle:1}:t<290?{throttle:1,jump:true}:{throttle:1}"
DODGE="t<240?{throttle:1}:t<246?{throttle:1,jump:true}:t<286?{throttle:1}:t<290?{throttle:1,jump:true,pitch:-1}:{throttle:1}"
want() { [ ${#ONLY[@]} -eq 0 ] && return 0; for n in "${ONLY[@]}"; do [ "$n" = "$1" ] && return 0; done; return 1; }
ONLY=("$@")
shot() { local n="$1"; shift; want "$n" || return 0; echo "== $n"; node scripts/fxshot.mjs --name "${P}_$n" --query "$Q" "$@" | tail -2 | cut -c1-160; }

shot boost --at 8,40,150 --script "{throttle:1,boost:true}" --eval "$AWAY"
shot boostside --at 120 --side "2.6,0.5,-0.6" --fov 30 --script "{throttle:1,boost:true}" --eval "$AWAY"
shot orange --at 150 --eval "window.__game.player.team=1;$AWAY" --script "{throttle:1,boost:true}"
shot orangeside --at 120 --side "2.6,0.5,-0.6" --fov 30 --eval "window.__game.player.team=1;$AWAY" --script "{throttle:1,boost:true}"
shot boostfar --at 150 --fixed "22,2.2,-38,0,0.6,-31" --fov 32 --script "{throttle:1,boost:true}" --eval "$AWAY"
shot boostshade --at 150 --eval "window.__game.player.place(3300,-4000,17,Math.PI/2);$AWAY" --script "{throttle:1,boost:true}"
shot sonic --at 236,250,330 --script "{throttle:1,boost:true}" --eval "$AWAY"
shot sonicfar --at 330 --fixed "24,2.2,3,0,0.6,12" --fov 32 --script "{throttle:1,boost:true}" --eval "$AWAY"
shot slide --at 250,275,300 --side "3,1.2,-2.5" --fov 45 --script "t<200?{throttle:1,boost:true}:{throttle:1,steer:1,handbrake:true}" --eval "$AWAY"
shot slidechase --at 275 --script "t<200?{throttle:1,boost:true}:{throttle:1,steer:1,handbrake:true}" --eval "$AWAY"
shot jump --at 250,262,294,304 --script "$JUMP" --eval "$AWAY"
shot dodge --at 294,304 --script "$DODGE" --eval "$AWAY"
shot land --at 132,140,160 --side "2.4,0.9,-1.6" --fov 45 --eval "window.__game.player.body.pos.z=8;$AWAY"
shot landchase --at 140 --eval "window.__game.player.body.pos.z=8;$AWAY"
shot ballhit --at 208,212,220,240 --script "{throttle:1,boost:true,ballCam:true}" --eval "const g=window.__game; g.world.ball.pos={x:0,y:-40,z:1.87};"
shot bounce --at 48,54,70 --fixed "5,2.2,-42,0,1,-35" --fov 55 --eval "const g=window.__game; g.world.ball.pos={x:0,y:-70,z:16}; g.world.ball.vel={x:0,y:0,z:-45};"
shot bwall --at 36,42,56 --fixed "30,5,-12,39.9,6,-20" --fov 50 --eval "const g=window.__game; g.world.ball.pos={x:66,y:-40,z:12}; g.world.ball.vel={x:60,y:0,z:0};"
shot carwall --at 42,48,60 --fixed "36,6.2,-13.5,39.8,6,-16" --fov 50 --eval "const g=window.__game; g.player.body.pos={x:70,y:-40,z:12}; g.player.body.vel={x:30,y:24,z:2};$AWAY"
shot scrape --at 50,62,80 --fixed "33,6.5,-16,39.8,5.6,-8" --fov 60 --eval "const g=window.__game; g.player.body.pos={x:70,y:-40,z:12}; g.player.body.vel={x:20,y:44,z:0};$AWAY"
shot bump --at 86,90,100 --script "{throttle:1,boost:true}" --eval "$ADD c.place(0,-3900,17,Math.PI/2);$AWAY"
shot demo --at 226,232,244,290 --script "{throttle:1,boost:true}" --eval "$ADD c.place(0,-1700,17,Math.PI/2);$AWAY" --fixed "5,2,-22,0,0.8,-17" --fov 55
shot demochase --at 232,250 --script "{throttle:1,boost:true}" --eval "$ADD c.place(0,-1700,17,Math.PI/2);$AWAY"
shot goal --at 30,40,90,150,260 --eval "$GOAL0" --fixed "14,3.5,26,2,4,50" --fov 60
shot goalmid --at 44,110,220 --eval "$GOAL0" --fixed "-10,2.2,-2,0,7,50" --fov 62
shot goalorange --at 44,110 --eval "$GOAL1" --fixed "14,3.5,-26,2,4,-50" --fov 60
shot goalfar --at 44,110 --eval "$GOAL0" --fixed "20,6,-40,0,6,50" --fov 50
shot trail --at 20,50 --eval "const g=window.__game; g.world.ball.pos={x:-10,y:-60,z:6}; g.world.ball.vel={x:12,y:55,z:14};"
shot respawn --at 40,66 --eval "$ADD c.place(0,-1700,17,Math.PI/2); c.demolish(0.5);$AWAY" --fixed "-22.5,1.5,41.5,-26.25,0.4,45" --fov 50
# checks rather than pairs: confetti landing, nothing through the goal's back, dust in the roof's shadow
shot goallate --at 150,260,400 --eval "$GOAL0" --fixed "10,5,30,0,2.5,49" --fov 60
shot goalback --at 60,150 --eval "$GOAL0" --fixed "16,9,62,0,2,52" --fov 55
shot landshade --at 140 --side "2.4,0.9,-1.6" --fov 45 --eval "const g=window.__game; g.player.place(3400,-3000,400,Math.PI/2);$AWAY"
# a goal in a real match (the goal lasts three seconds there): what is left in the air and on the grass later on
Q="&noui&nobot&mode=match${VQ_QUERY}"
shot goalmatch --at 60,120,190,230 --eval "const g=window.__game; for(let i=0;i<700;i+=2) g.stepFrames(2); g.world.ball.pos={x:6,y:96,z:5}; g.world.ball.vel={x:0,y:40,z:0};" --fixed "10,5,30,0,2.5,49" --fov 60
